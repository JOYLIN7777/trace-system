package com.trace.system.agenttool;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.common.ResultCode;
import com.trace.system.exception.BusinessException;
import com.trace.system.mapper.SystemUserMapper;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Map;

/**
 * 解析Agent回调里的「真实用户」，并换算成本系统角色。
 * <p>
 * 平台回调已通过HMAC验签证明来自通用Agent平台，身份来源优先级：
 * 1) context.userId（平台验签后的用户JWT里的 sub）；
 * 2) X-User-Token：按「base64url(JSON payload).签名」解出 sub/roles（不验签，信任边界来自平台HMAC）。
 * 本系统内用户主键即 sys_user.id，因此 sub 必须是数字；角色以 sys_user 表为准，查不到或已停用直接拒绝。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Component
public class AgentToolUserResolver {

    /**
     * 回调里识别出的调用主体。
     *
     * @param userId   本系统用户主键
     * @param username 登录名
     * @param role     sys_user.role（admin / user）
     */
    public record Caller(Long userId, String username, String role) {
    }

    private final SystemUserMapper systemUserMapper;
    private final ObjectMapper objectMapper;

    public AgentToolUserResolver(SystemUserMapper systemUserMapper, ObjectMapper objectMapper) {
        this.systemUserMapper = systemUserMapper;
        this.objectMapper = objectMapper;
    }

    /**
     * 解析并校验调用用户；用户不存在或已停用返回 null（由调用方转成403）。
     *
     * @param context    平台回调 body 的 context 节点
     * @param userToken  X-User-Token 请求头（可为空）
     */
    public Caller resolve(JsonNode context, String userToken) {
        String subject = context == null ? null : context.path("userId").asText(null);
        if (!StringUtils.hasText(subject)) {
            subject = subjectFromToken(userToken);
        }
        if (!StringUtils.hasText(subject)) {
            return null;
        }
        Long userId;
        try {
            userId = Long.parseLong(subject.trim());
        } catch (NumberFormatException e) {
            // 平台用户不是本系统数字主键（如用户名/UUID），无法映射到sys_user，按无权处理
            return null;
        }
        Map<String, Object> row = systemUserMapper.selectById(userId);
        if (row == null) {
            return null;
        }
        String status = String.valueOf(row.get("status"));
        if (!"启用".equals(status)) {
            return null;
        }
        return new Caller(userId, String.valueOf(row.get("username")), String.valueOf(row.get("role")));
    }

    /**
     * 从 X-User-Token 的 payload 段解出 sub（格式见平台 UserJwtVerifier：header.payload.signature）。
     */
    String subjectFromToken(String token) {
        if (!StringUtils.hasText(token)) {
            return null;
        }
        String[] parts = token.split("\\.");
        if (parts.length < 2) {
            return null;
        }
        try {
            byte[] decoded = Base64.getUrlDecoder().decode(parts[1]);
            Map<String, Object> payload = objectMapper.readValue(new String(decoded, StandardCharsets.UTF_8),
                    new TypeReference<Map<String, Object>>() {
                    });
            Object sub = payload.get("sub");
            return sub == null ? null : String.valueOf(sub);
        } catch (Exception e) {
            return null;
        }
    }

    /**
     * 业务数据不存在时统一抛业务异常。
     */
    static BusinessException notFound() {
        return new BusinessException(ResultCode.DATA_NOT_FOUND.getCode(), "未找到符合条件的业务数据");
    }
}
