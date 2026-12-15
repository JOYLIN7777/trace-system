package com.trace.system.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.common.ResultCode;
import com.trace.system.config.AuthProperties;
import com.trace.system.dto.auth.LoginReq;
import com.trace.system.dto.auth.LoginResp;
import com.trace.system.dto.auth.PasswordChangeReq;
import com.trace.system.dto.auth.UserCreateReq;
import com.trace.system.dto.auth.UserInfo;
import com.trace.system.dto.auth.UserUpdateReq;
import com.trace.system.exception.BusinessException;
import com.trace.system.security.AuthContext.AuthUser;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import javax.crypto.Mac;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 登录鉴权与用户管理服务。
 * <p>
 * - 密码：PBKDF2-HMAC-SHA256 加盐哈希（格式 pbkdf2$迭代次数$盐$哈希），不保存明文；
 * - 令牌：HMAC-SHA256 签名的无状态令牌（payload.signature），请求头 Authorization: Bearer &lt;token&gt;；
 * - 角色：admin 管理员可维护用户与系统设置，user 普通用户仅能使用业务功能与修改自己的密码。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class AuthService {

    private static final int PBKDF2_ITERATIONS = 120_000;
    private static final int SALT_BYTES = 16;
    private static final int HASH_BITS = 256;
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final String ROLE_ADMIN = "admin";
    private static final String ROLE_USER = "user";
    private static final String STATUS_ENABLED = "启用";
    private static final String STATUS_DISABLED = "停用";

    private final JdbcTemplate jdbcTemplate;
    private final AuthProperties authProperties;
    private final ObjectMapper objectMapper;

    /**
     * 用户表为空时初始化默认管理员账号（admin / 配置的默认密码，默认 admin123）。
     */
    public void ensureDefaultAdmin() {
        Integer count = jdbcTemplate.queryForObject("SELECT COUNT(1) FROM sys_user", Integer.class);
        if (count != null && count > 0) {
            return;
        }
        String password = StringUtils.hasText(authProperties.getDefaultAdminPassword())
                ? authProperties.getDefaultAdminPassword() : "admin123";
        jdbcTemplate.update(
                "INSERT INTO sys_user (username, password_hash, display_name, role, status) VALUES (?, ?, ?, ?, ?)",
                "admin", hashPassword(password), "系统管理员", ROLE_ADMIN, STATUS_ENABLED);
        log.info("已初始化默认管理员账号 admin（请登录后尽快修改密码）");
    }

    /**
     * 登录并签发令牌。
     *
     * @param req 登录请求
     * @return 登录响应（令牌 + 用户信息）
     */
    public LoginResp login(LoginReq req) {
        String username = req == null || req.getUsername() == null ? "" : req.getUsername().trim();
        String password = req == null || req.getPassword() == null ? "" : req.getPassword();
        if (username.isEmpty() || password.isEmpty()) {
            throw new BusinessException(ResultCode.AUTH_FAILED.getCode(), "请输入用户名和密码");
        }
        Map<String, Object> row = findRowByUsername(username);
        if (row == null || !verifyPassword(password, String.valueOf(row.get("password_hash")))) {
            throw new BusinessException(ResultCode.AUTH_FAILED.getCode(), "用户名或密码错误");
        }
        if (!STATUS_ENABLED.equals(String.valueOf(row.get("status")))) {
            throw new BusinessException(ResultCode.AUTH_FAILED.getCode(), "账号已停用，请联系管理员");
        }
        Long id = ((Number) row.get("id")).longValue();
        String role = String.valueOf(row.get("role"));
        long exp = System.currentTimeMillis() + authProperties.getTokenTtlHours() * 3600_000L;
        String token = signToken(id, username, role, exp);
        return new LoginResp(token, exp, toUserInfo(row));
    }

    /**
     * 校验令牌并返回登录用户。
     *
     * @param token 访问令牌
     * @return 登录用户；令牌无效或过期返回 null
     */
    public AuthUser verifyToken(String token) {
        if (!StringUtils.hasText(token)) {
            return null;
        }
        try {
            String[] parts = token.split("\\.");
            if (parts.length != 2) {
                return null;
            }
            byte[] expected = hmac(parts[0]);
            byte[] actual = Base64.getUrlDecoder().decode(parts[1]);
            if (!MessageDigest.isEqual(expected, actual)) {
                return null;
            }
            byte[] payloadBytes = Base64.getUrlDecoder().decode(parts[0]);
            Map<String, Object> payload = objectMapper.readValue(payloadBytes, new TypeReference<Map<String, Object>>() {
            });
            long exp = ((Number) payload.get("exp")).longValue();
            if (exp < System.currentTimeMillis()) {
                return null;
            }
            Long uid = ((Number) payload.get("uid")).longValue();
            String username = String.valueOf(payload.get("username"));
            String role = String.valueOf(payload.get("role"));
            // 以数据库最新状态为准：账号被停用或删除后令牌立即失效
            Map<String, Object> row = findRowById(uid);
            if (row == null || !STATUS_ENABLED.equals(String.valueOf(row.get("status")))) {
                return null;
            }
            return new AuthUser(uid, username, String.valueOf(row.get("role")), exp);
        } catch (Exception e) {
            return null;
        }
    }

    /**
     * 查询当前登录用户信息。
     *
     * @param userId 用户主键
     * @return 用户信息
     */
    public UserInfo getInfo(Long userId) {
        Map<String, Object> row = findRowById(userId);
        if (row == null) {
            throw new BusinessException(ResultCode.DATA_NOT_FOUND.getCode(), "用户不存在");
        }
        return toUserInfo(row);
    }

    /**
     * 修改自己的密码。
     *
     * @param userId 用户主键
     * @param req    修改密码请求
     */
    public void changePassword(Long userId, PasswordChangeReq req) {
        if (req == null || !StringUtils.hasText(req.getOldPassword()) || !StringUtils.hasText(req.getNewPassword())) {
            throw new BusinessException(ResultCode.PARAM_VALIDATE_FAILED.getCode(), "请输入原密码与新密码");
        }
        validatePassword(req.getNewPassword());
        Map<String, Object> row = findRowById(userId);
        if (row == null) {
            throw new BusinessException(ResultCode.DATA_NOT_FOUND.getCode(), "用户不存在");
        }
        if (!verifyPassword(req.getOldPassword(), String.valueOf(row.get("password_hash")))) {
            throw new BusinessException(ResultCode.AUTH_FAILED.getCode(), "原密码不正确");
        }
        if (req.getOldPassword().equals(req.getNewPassword())) {
            throw new BusinessException(ResultCode.PARAM_VALIDATE_FAILED.getCode(), "新密码不能与原密码相同");
        }
        jdbcTemplate.update(
                "UPDATE sys_user SET password_hash = ?, update_time = CURRENT_TIMESTAMP WHERE id = ?",
                hashPassword(req.getNewPassword()), userId);
    }

    /**
     * 列出全部用户（管理员）。
     *
     * @return 用户列表
     */
    public List<UserInfo> listUsers() {
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT id, username, password_hash, display_name, role, status, "
                        + "to_char(create_time, 'YYYY-MM-DD HH24:MI:SS') AS create_time, "
                        + "to_char(update_time, 'YYYY-MM-DD HH24:MI:SS') AS update_time "
                        + "FROM sys_user ORDER BY id");
        List<UserInfo> list = new ArrayList<>();
        for (Map<String, Object> row : rows) {
            list.add(toUserInfo(row));
        }
        return list;
    }

    /**
     * 新增用户（管理员）。
     *
     * @param req 新增请求
     * @return 新用户信息
     */
    @Transactional(rollbackFor = Exception.class)
    public UserInfo createUser(UserCreateReq req) {
        String username = req == null || req.getUsername() == null ? "" : req.getUsername().trim();
        if (!username.matches("[A-Za-z0-9_-]{2,32}")) {
            throw new BusinessException(ResultCode.PARAM_VALIDATE_FAILED.getCode(), "用户名只能包含字母、数字、下划线、短横线，长度 2~32 位");
        }
        if (findRowByUsername(username) != null) {
            throw new BusinessException(ResultCode.DUPLICATE_CODE.getCode(), "用户名已存在");
        }
        validatePassword(req.getPassword());
        String role = normalizeRole(req.getRole());
        String status = normalizeStatus(req.getStatus());
        String displayName = StringUtils.hasText(req.getDisplayName()) ? req.getDisplayName().trim() : username;
        jdbcTemplate.update(
                "INSERT INTO sys_user (username, password_hash, display_name, role, status) VALUES (?, ?, ?, ?, ?)",
                username, hashPassword(req.getPassword()), displayName, role, status);
        return toUserInfo(findRowByUsername(username));
    }

    /**
     * 编辑用户（管理员）：显示名 / 角色 / 状态 / 重置密码。
     *
     * @param id  用户主键
     * @param req 编辑请求
     * @return 更新后的用户信息
     */
    @Transactional(rollbackFor = Exception.class)
    public UserInfo updateUser(Long id, UserUpdateReq req) {
        Map<String, Object> row = findRowById(id);
        if (row == null) {
            throw new BusinessException(ResultCode.DATA_NOT_FOUND.getCode(), "用户不存在");
        }
        String role = req.getRole() != null ? normalizeRole(req.getRole()) : String.valueOf(row.get("role"));
        String status = req.getStatus() != null ? normalizeStatus(req.getStatus()) : String.valueOf(row.get("status"));
        String displayName = req.getDisplayName() != null && StringUtils.hasText(req.getDisplayName())
                ? req.getDisplayName().trim() : String.valueOf(row.get("display_name"));
        boolean wasEnabledAdmin = ROLE_ADMIN.equals(String.valueOf(row.get("role"))) && STATUS_ENABLED.equals(String.valueOf(row.get("status")));
        boolean stillEnabledAdmin = ROLE_ADMIN.equals(role) && STATUS_ENABLED.equals(status);
        if (wasEnabledAdmin && !stillEnabledAdmin && countEnabledAdmins() <= 1) {
            throw new BusinessException(ResultCode.BUSINESS_ERROR.getCode(), "至少保留一个启用状态的管理员账号");
        }
        jdbcTemplate.update(
                "UPDATE sys_user SET display_name = ?, role = ?, status = ?, update_time = CURRENT_TIMESTAMP WHERE id = ?",
                displayName, role, status, id);
        if (StringUtils.hasText(req.getPassword())) {
            validatePassword(req.getPassword());
            jdbcTemplate.update(
                    "UPDATE sys_user SET password_hash = ?, update_time = CURRENT_TIMESTAMP WHERE id = ?",
                    hashPassword(req.getPassword()), id);
        }
        return toUserInfo(findRowById(id));
    }

    /**
     * 删除用户（管理员，不能删除自己与最后一个管理员）。
     *
     * @param id         目标用户主键
     * @param operatorId 当前操作人主键
     */
    @Transactional(rollbackFor = Exception.class)
    public void deleteUser(Long id, Long operatorId) {
        if (id.equals(operatorId)) {
            throw new BusinessException(ResultCode.BUSINESS_ERROR.getCode(), "不能删除当前登录账号");
        }
        Map<String, Object> row = findRowById(id);
        if (row == null) {
            throw new BusinessException(ResultCode.DATA_NOT_FOUND.getCode(), "用户不存在");
        }
        if (ROLE_ADMIN.equals(String.valueOf(row.get("role"))) && countEnabledAdmins() <= 1) {
            throw new BusinessException(ResultCode.BUSINESS_ERROR.getCode(), "至少保留一个启用状态的管理员账号");
        }
        jdbcTemplate.update("DELETE FROM sys_user WHERE id = ?", id);
    }

    // ---------- 内部工具 ----------

    private int countEnabledAdmins() {
        Integer n = jdbcTemplate.queryForObject(
                "SELECT COUNT(1) FROM sys_user WHERE role = 'admin' AND status = '启用'", Integer.class);
        return n == null ? 0 : n;
    }

    private String normalizeRole(String role) {
        String r = role == null ? ROLE_USER : role.trim().toLowerCase();
        if (!ROLE_ADMIN.equals(r) && !ROLE_USER.equals(r)) {
            throw new BusinessException(ResultCode.PARAM_VALIDATE_FAILED.getCode(), "角色只能是 admin 或 user");
        }
        return r;
    }

    private String normalizeStatus(String status) {
        String s = status == null || status.isBlank() ? STATUS_ENABLED : status.trim();
        if (!STATUS_ENABLED.equals(s) && !STATUS_DISABLED.equals(s)) {
            throw new BusinessException(ResultCode.PARAM_VALIDATE_FAILED.getCode(), "状态只能是 启用 或 停用");
        }
        return s;
    }

    private void validatePassword(String password) {
        if (password == null || password.length() < 6) {
            throw new BusinessException(ResultCode.PARAM_VALIDATE_FAILED.getCode(), "密码至少 6 位");
        }
        if (password.length() > 64) {
            throw new BusinessException(ResultCode.PARAM_VALIDATE_FAILED.getCode(), "密码不能超过 64 位");
        }
    }

    private Map<String, Object> findRowByUsername(String username) {
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT id, username, password_hash, display_name, role, status, "
                        + "to_char(create_time, 'YYYY-MM-DD HH24:MI:SS') AS create_time, "
                        + "to_char(update_time, 'YYYY-MM-DD HH24:MI:SS') AS update_time "
                        + "FROM sys_user WHERE username = ?", username);
        return rows.isEmpty() ? null : rows.get(0);
    }

    private Map<String, Object> findRowById(Long id) {
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT id, username, password_hash, display_name, role, status, "
                        + "to_char(create_time, 'YYYY-MM-DD HH24:MI:SS') AS create_time, "
                        + "to_char(update_time, 'YYYY-MM-DD HH24:MI:SS') AS update_time "
                        + "FROM sys_user WHERE id = ?", id);
        return rows.isEmpty() ? null : rows.get(0);
    }

    private UserInfo toUserInfo(Map<String, Object> row) {
        return new UserInfo(
                ((Number) row.get("id")).longValue(),
                String.valueOf(row.get("username")),
                String.valueOf(row.get("display_name")),
                String.valueOf(row.get("role")),
                String.valueOf(row.get("status")),
                String.valueOf(row.get("create_time")),
                String.valueOf(row.get("update_time")));
    }

    /** PBKDF2-HMAC-SHA256 哈希：pbkdf2$迭代次数$盐(base64)$哈希(base64) */
    private String hashPassword(String raw) {
        try {
            byte[] salt = new byte[SALT_BYTES];
            RANDOM.nextBytes(salt);
            byte[] hash = pbkdf2(raw.toCharArray(), salt, PBKDF2_ITERATIONS);
            return "pbkdf2$" + PBKDF2_ITERATIONS + "$"
                    + Base64.getEncoder().encodeToString(salt) + "$"
                    + Base64.getEncoder().encodeToString(hash);
        } catch (Exception e) {
            throw new IllegalStateException("密码加密失败", e);
        }
    }

    private boolean verifyPassword(String raw, String stored) {
        try {
            String[] parts = stored.split("\\$");
            if (parts.length != 4 || !"pbkdf2".equals(parts[0])) {
                return false;
            }
            int iterations = Integer.parseInt(parts[1]);
            byte[] salt = Base64.getDecoder().decode(parts[2]);
            byte[] expected = Base64.getDecoder().decode(parts[3]);
            byte[] actual = pbkdf2(raw.toCharArray(), salt, iterations);
            return MessageDigest.isEqual(expected, actual);
        } catch (Exception e) {
            return false;
        }
    }

    private byte[] pbkdf2(char[] password, byte[] salt, int iterations) throws Exception {
        PBEKeySpec spec = new PBEKeySpec(password, salt, iterations, HASH_BITS);
        try {
            SecretKeyFactory factory = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256");
            return factory.generateSecret(spec).getEncoded();
        } finally {
            spec.clearPassword();
        }
    }

    private String signToken(Long uid, String username, String role, long exp) {
        try {
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("uid", uid);
            payload.put("username", username);
            payload.put("role", role);
            payload.put("exp", exp);
            String body = Base64.getUrlEncoder().withoutPadding()
                    .encodeToString(objectMapper.writeValueAsBytes(payload));
            String sig = Base64.getUrlEncoder().withoutPadding().encodeToString(hmac(body));
            return body + "." + sig;
        } catch (Exception e) {
            throw new IllegalStateException("令牌签发失败", e);
        }
    }

    private byte[] hmac(String body) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(authProperties.getSecret().getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        return mac.doFinal(body.getBytes(StandardCharsets.UTF_8));
    }
}
