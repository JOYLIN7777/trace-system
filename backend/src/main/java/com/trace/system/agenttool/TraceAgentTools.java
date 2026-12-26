package com.trace.system.agenttool;

import com.fasterxml.jackson.databind.JsonNode;
import com.trace.system.agenttool.AgentToolUserResolver.Caller;
import com.trace.system.exception.BusinessException;
import com.trace.system.service.ProjectArchiveStore;
import com.trace.system.service.ToolPermissionRegistry;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * 通用Agent平台可调用的业务工具实现（只读）。
 * <p>
 * 数据来自 user_data_store 的真实项目档案（ProjectArchiveStore），不再查询旧关系表。
 * 项目范围由回调 context（projectCode 优先、bizKey 兜底）锁定；context 未传项目编码时才跨桶聚合。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class TraceAgentTools {

    /** 工具名：按接口编号/名称查接口档案 */
    public static final String TOOL_GET_INTERFACE_DETAIL = "trace_get_interface_detail";
    /** 工具名：查最近变更记录 */
    public static final String TOOL_LIST_RECENT_CHANGES = "trace_list_recent_changes";
    /** 工具名：查运维手册 */
    public static final String TOOL_GET_RUNBOOK = "trace_get_runbook";

    /** 工具名 -> 本系统对外回调工具权限声明（与平台 ag_tool 注册表同名同口径） */
    private static final Map<String, ToolPermissionRegistry.ToolPermission> PERMISSIONS = permissions();

    private static final int DEFAULT_LIMIT = 5;
    private static final int MAX_LIMIT = 20;
    private static final int MAX_CHANGED_FILES = 10;
    private static final int RUNBOOK_SUMMARY_CHARS = 400;

    private static Map<String, ToolPermissionRegistry.ToolPermission> permissions() {
        Map<String, ToolPermissionRegistry.ToolPermission> map = new LinkedHashMap<>();
        for (ToolPermissionRegistry.ToolPermission p : ToolPermissionRegistry.all()) {
            map.put(p.name(), p);
        }
        return Map.copyOf(map);
    }

    private final ProjectArchiveStore projectArchiveStore;

    /**
     * 是否为本系统承接的工具。
     */
    public boolean supports(String toolName) {
        return PERMISSIONS.containsKey(toolName);
    }

    /**
     * 站内工具权限注册表里该工具的声明（未登记返回 null）。
     */
    public ToolPermissionRegistry.ToolPermission permissionOf(String toolName) {
        return PERMISSIONS.get(toolName);
    }

    /**
     * 该工具是否允许当前角色调用（与站内智能体的工具权限注册表同一口径，未知工具拒绝）。
     */
    public boolean allowedFor(ToolPermissionRegistry.ToolPermission permission, Caller caller) {
        String role = ToolPermissionRegistry.normalizeRole(caller.role());
        return permission.roles().contains(role);
    }

    /**
     * 兼容旧三参调用（无 context 时不锁定单一项目）。
     */
    public Map<String, Object> execute(String toolName, JsonNode arguments, Caller caller) {
        return execute(toolName, arguments, caller, null);
    }

    /**
     * 执行工具：项目范围只取 context 的 projectCode / bizKey，忽略模型在 arguments 里传入的 projectCode。
     */
    public Map<String, Object> execute(String toolName, JsonNode arguments, Caller caller, JsonNode context) {
        JsonNode args = arguments == null || arguments.isNull() ? null : arguments;
        String projectCode = projectCodeOf(context);
        switch (toolName) {
            case TOOL_GET_INTERFACE_DETAIL:
                return getInterfaceDetail(args, projectCode);
            case TOOL_LIST_RECENT_CHANGES:
                return listRecentChanges(args, projectCode);
            case TOOL_GET_RUNBOOK:
                return getRunbook(args, projectCode);
            default:
                throw new BusinessException(1002, "不支持的工具：" + toolName);
        }
    }

    private static String projectCodeOf(JsonNode context) {
        if (context == null || context.isNull()) {
            return null;
        }
        String pc = textArg(context, "projectCode");
        return StringUtils.hasText(pc) ? pc : textArg(context, "bizKey");
    }

    private Map<String, Object> getInterfaceDetail(JsonNode args, String projectCode) {
        List<JsonNode> all = projectArchiveStore.interfaces(projectCode);
        String interfaceId = textArg(args, "interfaceId");
        String keyword = textArg(args, "keyword");
        int limit = limitArg(args);

        if (StringUtils.hasText(interfaceId)) {
            JsonNode exact = findExactInterface(all, interfaceId);
            if (exact != null) {
                String pc = effectivePc(projectCode, exact);
                Map<String, Object> result = new LinkedHashMap<>();
                result.put("projectCode", pc);
                result.put("interface", toInterfaceView(exact, pc));
                return result;
            }
        }

        String kw = StringUtils.hasText(keyword) ? keyword : interfaceId;
        List<Map<String, Object>> items = new ArrayList<>();
        for (JsonNode item : all) {
            if (StringUtils.hasText(kw) && !containsIgnoreCase(joinText(item,
                    "interfaceId", "name", "path", "summary", "detailRules", "module", "sourceFile"), kw)) {
                continue;
            }
            items.add(toInterfaceView(item, effectivePc(projectCode, item)));
            if (items.size() >= limit) {
                break;
            }
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("keyword", kw == null ? "" : kw);
        result.put("projectCode", projectCode == null ? "" : projectCode);
        result.put("items", items);
        result.put("count", items.size());
        if (items.isEmpty()) {
            result.put("message", "当前项目档案中未收录匹配的接口");
        }
        return result;
    }

    private static JsonNode findExactInterface(List<JsonNode> all, String interfaceId) {
        for (JsonNode item : all) {
            String code = item.path("interfaceId").asText("");
            if (StringUtils.hasText(code) && code.equalsIgnoreCase(interfaceId)) {
                return item;
            }
        }
        if (interfaceId.matches("\\d+")) {
            try {
                long targetId = Long.parseLong(interfaceId);
                for (JsonNode item : all) {
                    JsonNode idNode = item.path("id");
                    if (idNode.isNumber() && idNode.asLong() == targetId) {
                        return item;
                    }
                }
            } catch (NumberFormatException e) {
                log.debug("interfaceId 超出长整型范围，忽略按 id 匹配：{}", interfaceId);
            }
        }
        return null;
    }

    private Map<String, Object> listRecentChanges(JsonNode args, String projectCode) {
        String keyword = textArg(args, "keyword");
        String interfaceId = textArg(args, "interfaceId");
        String filter = StringUtils.hasText(keyword) ? keyword : interfaceId;
        int limit = limitArg(args);

        List<JsonNode> matched = new ArrayList<>();
        for (JsonNode item : projectArchiveStore.changes(projectCode)) {
            if (StringUtils.hasText(filter) && !containsIgnoreCase(joinText(item,
                    "changeNo", "summary", "reason", "author", "commitHash", "affectedApis"), filter)) {
                continue;
            }
            matched.add(item);
        }
        matched.sort(Comparator.comparing((JsonNode c) -> c.path("createdAt").asText("")).reversed());

        List<Map<String, Object>> items = new ArrayList<>();
        for (JsonNode item : matched) {
            if (items.size() >= limit) {
                break;
            }
            String pc = effectivePc(projectCode, item);
            String changeNo = item.path("changeNo").asText("");
            List<Object> files = listValue(item.get("changedFiles"));
            List<Object> topFiles = new ArrayList<>(files.subList(0, Math.min(MAX_CHANGED_FILES, files.size())));

            Map<String, Object> view = new LinkedHashMap<>();
            view.put("id", toJavaValue(item.get("id")));
            view.put("changeNo", changeNo);
            view.put("summary", text(item, "summary"));
            view.put("changeType", text(item, "changeType"));
            view.put("breaking", item.path("breaking").asBoolean(false));
            view.put("status", text(item, "status"));
            view.put("affectedApis", listValue(item.get("affectedApis")));
            view.put("reason", text(item, "reason"));
            view.put("author", text(item, "author"));
            view.put("branch", text(item, "branch"));
            view.put("commitHash", text(item, "commitHash"));
            view.put("notes", text(item, "notes"));
            view.put("createdAt", text(item, "createdAt"));
            view.put("changedFiles", topFiles);
            view.put("route", "/projects/" + pc + "/changes?open=" + urlEncode(changeNo));
            items.add(view);
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("filter", filter == null ? "" : filter);
        result.put("projectCode", projectCode == null ? "" : projectCode);
        result.put("items", items);
        result.put("count", items.size());
        if (items.isEmpty()) {
            result.put("message", "当前项目档案中未收录相关变更记录");
        }
        return result;
    }

    private Map<String, Object> getRunbook(JsonNode args, String projectCode) {
        String idText = textArg(args, "id");
        List<JsonNode> all = projectArchiveStore.runbooks(projectCode);

        if (StringUtils.hasText(idText)) {
            JsonNode hit = null;
            for (JsonNode item : all) {
                if (idMatches(item.path("id"), idText)) {
                    hit = item;
                    break;
                }
            }
            Map<String, Object> result = new LinkedHashMap<>();
            if (hit != null) {
                String pc = effectivePc(projectCode, hit);
                result.put("projectCode", pc);
                result.put("runbook", toRunbookView(hit, pc, true));
            } else {
                result.put("projectCode", projectCode == null ? "" : projectCode);
                result.put("runbook", null);
                result.put("message", "当前项目未找到该运维手册");
            }
            return result;
        }

        String keyword = textArg(args, "keyword");
        int limit = limitArg(args);
        List<Map<String, Object>> items = new ArrayList<>();
        for (JsonNode item : all) {
            if (StringUtils.hasText(keyword) && !containsIgnoreCase(
                    joinText(item, "title", "category", "content"), keyword)) {
                continue;
            }
            items.add(toRunbookView(item, effectivePc(projectCode, item), false));
            if (items.size() >= limit) {
                break;
            }
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("keyword", keyword == null ? "" : keyword);
        result.put("projectCode", projectCode == null ? "" : projectCode);
        result.put("items", items);
        result.put("count", items.size());
        return result;
    }

    private static boolean idMatches(JsonNode idNode, String idText) {
        if (idNode == null || idNode.isNull() || idNode.isMissingNode()) {
            return false;
        }
        if (idNode.asText("").equals(idText)) {
            return true;
        }
        if (idText.matches("\\d+")) {
            try {
                long target = Long.parseLong(idText);
                return idNode.isNumber() && idNode.asLong() == target;
            } catch (NumberFormatException ignored) {
                return false;
            }
        }
        return false;
    }

    private Map<String, Object> toInterfaceView(JsonNode r, String pc) {
        String interfaceId = text(r, "interfaceId");
        Map<String, Object> view = new LinkedHashMap<>();
        view.put("id", toJavaValue(r.get("id")));
        view.put("interfaceId", interfaceId);
        view.put("name", text(r, "name"));
        view.put("method", text(r, "method"));
        view.put("path", text(r, "path"));
        view.put("module", text(r, "module"));
        view.put("summary", text(r, "summary"));
        view.put("detailRules", text(r, "detailRules"));
        view.put("fields", listValue(r.get("fields")));
        view.put("calls", listValue(r.get("calls")));
        view.put("calledBy", listValue(r.get("calledBy")));
        view.put("relatedTables", listValue(r.get("relatedTables")));
        view.put("owner", text(r, "owner"));
        view.put("status", text(r, "status"));
        view.put("sourceFile", text(r, "sourceFile"));
        view.put("route", "/projects/" + pc + "/interfaces?open=" + urlEncode(interfaceId));
        return view;
    }

    private Map<String, Object> toRunbookView(JsonNode r, String pc, boolean fullContent) {
        String idText = r.path("id").asText("");
        String content = text(r, "content");
        if (!fullContent && content.length() > RUNBOOK_SUMMARY_CHARS) {
            content = content.substring(0, RUNBOOK_SUMMARY_CHARS);
        }
        Map<String, Object> view = new LinkedHashMap<>();
        view.put("id", toJavaValue(r.get("id")));
        view.put("title", text(r, "title"));
        view.put("category", text(r, "category"));
        view.put("severity", text(r, "severity"));
        view.put("owner", text(r, "owner"));
        view.put("content", content);
        view.put("route", "/projects/" + pc + "/ops?open=" + urlEncode(idText));
        return view;
    }

    private static String effectivePc(String contextPc, JsonNode item) {
        if (StringUtils.hasText(contextPc)) {
            return contextPc;
        }
        return item == null ? "" : item.path("projectCode").asText("");
    }

    private static String urlEncode(String s) {
        return URLEncoder.encode(s == null ? "" : s, StandardCharsets.UTF_8);
    }

    private static String text(JsonNode node, String field) {
        if (node == null) {
            return "";
        }
        JsonNode v = node.path(field);
        return v.isMissingNode() || v.isNull() || v.isContainerNode() ? "" : v.asText("");
    }

    private static String joinText(JsonNode item, String... fields) {
        StringBuilder sb = new StringBuilder();
        for (String field : fields) {
            JsonNode v = item.path(field);
            if (v.isArray()) {
                for (JsonNode el : v) {
                    if (!el.isContainerNode()) {
                        sb.append(el.asText("")).append(' ');
                    }
                }
            } else if (!v.isMissingNode() && !v.isNull() && !v.isObject()) {
                sb.append(v.asText("")).append(' ');
            }
            sb.append(' ');
        }
        return sb.toString();
    }

    private static List<Object> listValue(JsonNode node) {
        List<Object> list = new ArrayList<>();
        if (node != null && node.isArray()) {
            for (JsonNode el : node) {
                list.add(toJavaValue(el));
            }
        }
        return list;
    }

    private static Object toJavaValue(JsonNode node) {
        if (node == null || node.isNull() || node.isMissingNode()) {
            return "";
        }
        if (node.isNumber()) {
            return node.numberValue();
        }
        if (node.isBoolean()) {
            return node.booleanValue();
        }
        if (node.isArray()) {
            return listValue(node);
        }
        if (node.isObject()) {
            Map<String, Object> map = new LinkedHashMap<>();
            Iterator<Map.Entry<String, JsonNode>> it = node.fields();
            while (it.hasNext()) {
                Map.Entry<String, JsonNode> e = it.next();
                map.put(e.getKey(), toJavaValue(e.getValue()));
            }
            return map;
        }
        return node.asText("");
    }

    private static boolean containsIgnoreCase(String source, String keyword) {
        return source.toLowerCase(Locale.ROOT).contains(keyword.toLowerCase(Locale.ROOT));
    }

    private static String textArg(JsonNode args, String name) {
        if (args == null || !args.hasNonNull(name)) {
            return null;
        }
        JsonNode node = args.get(name);
        if (node.isContainerNode()) {
            return null;
        }
        String value = node.asText();
        return StringUtils.hasText(value) ? value.trim() : null;
    }

    private static int limitArg(JsonNode args) {
        Integer limit = null;
        if (args != null && args.hasNonNull("limit")) {
            JsonNode node = args.get("limit");
            if (node.isNumber()) {
                limit = node.asInt();
            } else {
                try {
                    limit = Integer.parseInt(node.asText().trim());
                } catch (NumberFormatException e) {
                    throw new BusinessException(1001, "参数 limit 必须是数字");
                }
            }
        }
        if (limit == null || limit <= 0) {
            return DEFAULT_LIMIT;
        }
        return Math.min(limit, MAX_LIMIT);
    }
}
