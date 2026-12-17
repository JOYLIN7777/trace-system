package com.trace.system.service;

import com.trace.system.common.ResultCode;
import com.trace.system.dto.agent.ToolPermissionSaveReq;
import com.trace.system.exception.BusinessException;
import com.trace.system.mapper.RoleToolPermissionMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 智能体工具权限服务：权限矩阵（角色 × 工具）统一由数据库 role_tool_permission 驱动。
 * <p>
 * 工具目录（名称 / 中文用途 / 是否写入类）仍由 {@link ToolPermissionRegistry} 声明，
 * 某个角色能否调用某个工具以数据库为准；数据库无记录或不可用时回退注册表默认值，未知工具默认拒绝。
 * 前端按本服务返回的矩阵过滤发给模型的工具定义，后端代理转发上游前再按同一矩阵兜底过滤。
 * 管理员在「系统维护 → 权限管理」页签编辑后调用 {@link #save(List)} 落库，立即对所有用户生效。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class ToolPermissionService {

    private final RoleToolPermissionMapper permissionMapper;

    /**
     * 读取完整权限矩阵（工具目录顺序 × 角色是否允许）。
     * 数据库缺少某行时沿用注册表默认值。
     *
     * @return 工具名 → (角色 → 是否允许)
     */
    public Map<String, Map<String, Boolean>> loadMatrix() {
        Map<String, Map<String, Boolean>> matrix = new LinkedHashMap<>();
        for (ToolPermissionRegistry.ToolPermission p : ToolPermissionRegistry.all()) {
            Map<String, Boolean> byRole = new LinkedHashMap<>();
            byRole.put(ToolPermissionRegistry.ROLE_USER, p.roles().contains(ToolPermissionRegistry.ROLE_USER));
            byRole.put(ToolPermissionRegistry.ROLE_ADMIN, p.roles().contains(ToolPermissionRegistry.ROLE_ADMIN));
            matrix.put(p.name(), byRole);
        }
        try {
            List<Map<String, Object>> rows = permissionMapper.listAll();
            for (Map<String, Object> row : rows) {
                if (row == null) {
                    continue;
                }
                String role = ToolPermissionRegistry.normalizeRole(str(row.get("role")));
                String tool = str(row.get("toolName"));
                Boolean allowed = bool(row.get("allowed"));
                if (tool != null && allowed != null && matrix.containsKey(tool)) {
                    matrix.get(tool).put(role, allowed);
                }
            }
        } catch (Exception e) {
            log.warn("读取工具权限矩阵失败，回退默认权限：{}", e.getMessage());
        }
        return matrix;
    }

    /**
     * 某角色可用的工具名集合。
     *
     * @param role 角色（admin / user）
     * @return 可用工具名集合
     */
    public Set<String> allowedNames(String role) {
        String r = ToolPermissionRegistry.normalizeRole(role);
        Set<String> names = new LinkedHashSet<>();
        for (Map.Entry<String, Map<String, Boolean>> e : loadMatrix().entrySet()) {
            if (Boolean.TRUE.equals(e.getValue().get(r))) {
                names.add(e.getKey());
            }
        }
        return names;
    }

    /**
     * 判断某角色是否可用某个工具（未知工具一律拒绝）。
     *
     * @param name 工具名
     * @param role 角色
     * @return 是否允许
     */
    public boolean isAllowed(String name, String role) {
        return name != null && allowedNames(role).contains(name);
    }

    /**
     * 按权限矩阵过滤 OpenAI function-calling 格式的 tools 数组（保持原顺序）。
     *
     * @param tools 原始工具定义列表
     * @param role  角色
     * @return 过滤后的工具定义列表（可能为空）
     */
    public List<Map<String, Object>> filterTools(List<Map<String, Object>> tools, String role) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (tools == null || tools.isEmpty()) {
            return out;
        }
        Set<String> allowed = allowedNames(role);
        for (Map<String, Object> tool : tools) {
            if (tool == null) {
                continue;
            }
            String name = null;
            Object fn = tool.get("function");
            if (fn instanceof Map<?, ?> fnMap) {
                Object n = fnMap.get("name");
                name = n == null ? null : String.valueOf(n);
            }
            if (name != null && allowed.contains(name)) {
                out.add(tool);
            }
        }
        return out;
    }

    /**
     * 供接口返回的权限矩阵（工具目录顺序）：每行包含 name / label / write / roles / user / admin。
     *
     * @return 权限矩阵行列表
     */
    public List<Map<String, Object>> describe() {
        Map<String, Map<String, Boolean>> matrix = loadMatrix();
        List<Map<String, Object>> out = new ArrayList<>();
        for (ToolPermissionRegistry.ToolPermission p : ToolPermissionRegistry.all()) {
            Map<String, Boolean> byRole = matrix.get(p.name());
            boolean user = Boolean.TRUE.equals(byRole.get(ToolPermissionRegistry.ROLE_USER));
            boolean admin = Boolean.TRUE.equals(byRole.get(ToolPermissionRegistry.ROLE_ADMIN));
            List<String> roles = new ArrayList<>();
            if (user) {
                roles.add(ToolPermissionRegistry.ROLE_USER);
            }
            if (admin) {
                roles.add(ToolPermissionRegistry.ROLE_ADMIN);
            }
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("name", p.name());
            row.put("label", p.label());
            row.put("write", p.write());
            row.put("roles", roles);
            row.put("user", user);
            row.put("admin", admin);
            out.add(row);
        }
        return out;
    }

    /**
     * 保存权限矩阵：只接受工具目录中存在的工具名，未传的角色字段保持原值。
     *
     * @param items 管理员提交的权限项
     * @return 保存后的权限矩阵
     */
    @Transactional(rollbackFor = Exception.class)
    public List<Map<String, Object>> save(List<ToolPermissionSaveReq.Item> items) {
        if (items == null || items.isEmpty()) {
            throw new BusinessException(ResultCode.PARAM_VALIDATE_FAILED.getCode(), "权限列表不能为空");
        }
        Map<String, Map<String, Boolean>> matrix = loadMatrix();
        for (ToolPermissionSaveReq.Item item : items) {
            if (item == null || !StringUtils.hasText(item.getName())) {
                throw new BusinessException(ResultCode.PARAM_VALIDATE_FAILED.getCode(), "存在空的工具名");
            }
            String name = item.getName().trim();
            Map<String, Boolean> byRole = matrix.get(name);
            if (byRole == null) {
                throw new BusinessException(ResultCode.PARAM_VALIDATE_FAILED.getCode(), "未知工具：" + name);
            }
            if (item.getUser() != null) {
                byRole.put(ToolPermissionRegistry.ROLE_USER, item.getUser());
            }
            if (item.getAdmin() != null) {
                byRole.put(ToolPermissionRegistry.ROLE_ADMIN, item.getAdmin());
            }
        }
        List<Map<String, Object>> rows = new ArrayList<>();
        for (Map.Entry<String, Map<String, Boolean>> e : matrix.entrySet()) {
            for (String role : List.of(ToolPermissionRegistry.ROLE_USER, ToolPermissionRegistry.ROLE_ADMIN)) {
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("role", role);
                row.put("toolName", e.getKey());
                row.put("allowed", Boolean.TRUE.equals(e.getValue().get(role)));
                rows.add(row);
            }
        }
        permissionMapper.upsertBatch(rows);
        return describe();
    }

    private static String str(Object v) {
        return v == null ? null : String.valueOf(v).trim();
    }

    private static Boolean bool(Object v) {
        if (v instanceof Boolean b) {
            return b;
        }
        if (v instanceof Number n) {
            return n.intValue() != 0;
        }
        if (v instanceof String s) {
            String t = s.trim().toLowerCase();
            if ("true".equals(t) || "t".equals(t) || "1".equals(t)) {
                return Boolean.TRUE;
            }
            if ("false".equals(t) || "f".equals(t) || "0".equals(t)) {
                return Boolean.FALSE;
            }
        }
        return null;
    }
}
