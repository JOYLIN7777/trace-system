package com.trace.system.service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 业务系统对外回调工具权限注册表：集中声明平台可通过 /agent-tools/{toolName} 调用的业务查询与写入工具及允许角色。
 * <p>
 * 本系统不内置任何 Agent/LLM/会话逻辑；工具编排、记忆、审批与规则全部在通用Agent平台完成。
 * 这里只做业务回调接口的服务端角色兜底校验（查询类用户/管理员可用，术语写入仅管理员），未知工具默认拒绝。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
public final class ToolPermissionRegistry {

    /** 角色：普通用户 */
    public static final String ROLE_USER = "user";

    /** 角色：管理员 */
    public static final String ROLE_ADMIN = "admin";

    private static final List<String> BOTH = List.of(ROLE_USER, ROLE_ADMIN);
    private static final List<String> ADMIN_ONLY = List.of(ROLE_ADMIN);

    /** 单个工具的权限声明 */
    public record ToolPermission(String name, String label, boolean write, List<String> roles) {
    }

    private static final List<ToolPermission> TOOLS = List.of(
            new ToolPermission("trace_get_interface_detail", "查询接口档案", false, BOTH),
            new ToolPermission("trace_list_recent_changes", "查询最近变更记录", false, BOTH),
            new ToolPermission("trace_get_runbook", "查询运维手册", false, BOTH),
            new ToolPermission("trace_get_commit_detail", "查询提交详情与文件修改行", false, BOTH),
            new ToolPermission("trace_add_glossary_term", "新增项目术语", true, ADMIN_ONLY),
            new ToolPermission("trace_update_glossary_term", "修改项目术语", true, ADMIN_ONLY)
    );

    private ToolPermissionRegistry() {
    }

    /**
     * 规范化角色：只有明确是 admin 才按管理员处理，其余（含 null/未知）一律按普通用户。
     *
     * @param role 原始角色字符串
     * @return admin 或 user
     */
    public static String normalizeRole(String role) {
        return ROLE_ADMIN.equalsIgnoreCase(role) ? ROLE_ADMIN : ROLE_USER;
    }

    /**
     * 全部工具权限声明（注册表原始清单）。
     *
     * @return 工具权限列表
     */
    public static List<ToolPermission> all() {
        return TOOLS;
    }

    /**
     * 某角色可用的工具名集合。
     *
     * @param role 角色（admin / user）
     * @return 可用工具名集合
     */
    public static Set<String> allowedNames(String role) {
        String r = normalizeRole(role);
        Set<String> names = new LinkedHashSet<>();
        for (ToolPermission p : TOOLS) {
            if (p.roles().contains(r)) {
                names.add(p.name());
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
    public static boolean isAllowed(String name, String role) {
        return name != null && allowedNames(role).contains(name);
    }

    /**
     * 按角色过滤 OpenAI function-calling 格式的 tools 数组（保持原顺序）。
     *
     * @param tools 原始工具定义列表
     * @param role  角色
     * @return 过滤后的工具定义列表（可能为空）
     */
    public static List<Map<String, Object>> filterTools(List<Map<String, Object>> tools, String role) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (tools == null || tools.isEmpty()) {
            return out;
        }
        Set<String> allowed = allowedNames(role);
        for (Map<String, Object> tool : tools) {
            if (tool == null) {
                continue;
            }
            Object fn = tool.get("function");
            String name = null;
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
     * 供接口返回的注册表（按角色归类，便于前端展示）。
     *
     * @return 注册表行列表
     */
    public static List<Map<String, Object>> describe() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (ToolPermission p : TOOLS) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("name", p.name());
            row.put("label", p.label());
            row.put("write", p.write());
            row.put("roles", p.roles());
            out.add(row);
        }
        return out;
    }
}
