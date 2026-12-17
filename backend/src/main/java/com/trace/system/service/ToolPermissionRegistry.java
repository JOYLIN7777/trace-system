package com.trace.system.service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 智能体工具权限注册表：集中声明每个工具的用途、是否写入类以及允许使用的角色。
 * <p>
 * 前端会按当前登录角色只把有权限的工具定义发给模型；后端代理在转发上游请求前再按本注册表
 * 过滤一次 tools（服务端兜底，防止绕过前端直接构造请求），未知工具默认拒绝。
 * 前端对应文件：frontend/src/lib/toolPermissions.ts（两边工具清单需保持一致）。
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
            new ToolPermission("list_projects", "列出项目", false, BOTH),
            new ToolPermission("open_page", "打开页面", false, BOTH),
            new ToolPermission("search_knowledge", "检索知识库", false, BOTH),
            new ToolPermission("search_code", "检索源码线索", false, BOTH),
            new ToolPermission("list_interfaces", "列出接口", false, BOTH),
            new ToolPermission("get_interface_detail", "读取接口档案", false, BOTH),
            new ToolPermission("get_change_detail", "读取变更档案", false, BOTH),
            new ToolPermission("get_runbook", "读取运维手册", false, BOTH),
            new ToolPermission("get_project_overview", "读取项目档案", false, BOTH),
            new ToolPermission("trace_question", "问题追溯", false, BOTH),
            new ToolPermission("inspect_archive", "档案巡检", false, BOTH),
            new ToolPermission("save_project_analysis", "写入项目档案", true, ADMIN_ONLY),
            new ToolPermission("compare_changes", "对比变更差异", false, BOTH),
            new ToolPermission("timeline", "查看变更时间线", false, BOTH),
            new ToolPermission("find_usage", "分析引用与影响范围", false, BOTH),
            new ToolPermission("explain_error", "定位错误码", false, BOTH)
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
