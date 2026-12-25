package com.trace.system.agenttool;

import com.fasterxml.jackson.databind.JsonNode;
import com.trace.system.agenttool.AgentToolUserResolver.Caller;
import com.trace.system.dto.req.ChangeRecordQueryReq;
import com.trace.system.dto.req.InterfaceArchiveQueryReq;
import com.trace.system.dto.req.OpsRunbookQueryReq;
import com.trace.system.dto.resp.ChangeRecordResp;
import com.trace.system.dto.resp.InterfaceArchiveResp;
import com.trace.system.dto.resp.OpsRunbookResp;
import com.trace.system.exception.BusinessException;
import com.trace.system.service.ChangeRecordService;
import com.trace.system.service.InterfaceArchiveService;
import com.trace.system.service.OpsRunbookService;
import com.trace.system.service.ToolPermissionRegistry;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 通用Agent平台可调用的业务工具实现（目前只有只读工具）。
 * <p>
 * 工具名与平台 agent.tools.remote 配置里的 name 一一对应；这里只负责「按参数查现有业务服务 + 裁剪输出字段」，
 * 鉴权、验签、真实用户识别在 controller 完成。新增业务工具：在此加一个 case，并在平台工具注册表登记同名定义。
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

    /** 工具名 -> 站内智能体工具权限注册表里的同名工具（角色权限与其同口径；平台工具名带 trace_ 前缀） */
    private static final Map<String, ToolPermissionRegistry.ToolPermission> PERMISSIONS = permissions();

    private static Map<String, ToolPermissionRegistry.ToolPermission> permissions() {
        Map<String, ToolPermissionRegistry.ToolPermission> map = new LinkedHashMap<>();
        for (ToolPermissionRegistry.ToolPermission p : ToolPermissionRegistry.all()) {
            if ("list_interfaces".equals(p.name())) {
                map.put(TOOL_GET_INTERFACE_DETAIL, p);
            } else if ("get_interface_detail".equals(p.name())) {
                map.put(TOOL_LIST_RECENT_CHANGES, p);
            } else if ("get_runbook".equals(p.name())) {
                map.put(TOOL_GET_RUNBOOK, p);
            }
        }
        return Map.copyOf(map);
    }

    private static final int DEFAULT_LIMIT = 5;
    private static final int MAX_LIMIT = 20;

    private final InterfaceArchiveService interfaceArchiveService;
    private final ChangeRecordService changeRecordService;
    private final OpsRunbookService opsRunbookService;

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
     * 执行工具，返回给模型的结果对象（会被序列化为工具回调响应体）。
     */
    public Map<String, Object> execute(String toolName, JsonNode arguments, Caller caller) {
        JsonNode args = arguments == null || arguments.isNull() ? null : arguments;
        switch (toolName) {
            case TOOL_GET_INTERFACE_DETAIL:
                return getInterfaceDetail(args);
            case TOOL_LIST_RECENT_CHANGES:
                return listRecentChanges(args);
            case TOOL_GET_RUNBOOK:
                return getRunbook(args);
            default:
                throw new BusinessException(1002, "不支持的工具：" + toolName);
        }
    }

    /**
     * 查接口档案：有 interfaceId（主键）则查详情；否则按接口标识/名称关键字分页查询，最多返回 limit 条。
     */
    private Map<String, Object> getInterfaceDetail(JsonNode args) {
        Long id = longArg(args, "interfaceId");
        if (id != null) {
            return Map.of("interface", toInterfaceView(interfaceArchiveService.getDetail(id)));
        }
        String keyword = textArg(args, "keyword");
        if (!StringUtils.hasText(keyword)) {
            throw new BusinessException(1001, "请至少提供 interfaceId 或 keyword 之一");
        }
        InterfaceArchiveQueryReq query = new InterfaceArchiveQueryReq();
        query.setInterfaceId(keyword);
        query.setName(keyword);
        query.setPageNum(1);
        query.setPageSize(limitArg(args));
        List<InterfaceArchiveResp> records = interfaceArchiveService.pageList(query).getRecords();
        if (records == null) {
            records = List.of();
        }
        List<Map<String, Object>> list = new ArrayList<>();
        for (InterfaceArchiveResp record : records) {
            list.add(toInterfaceView(record));
        }
        return Map.of("keyword", keyword, "items", list, "count", list.size());
    }

    /**
     * 查最近变更：按变更编号关键字（缺省用 interfaceId 作为关键字）分页查，按创建时间倒序取前 limit 条。
     */
    private Map<String, Object> listRecentChanges(JsonNode args) {
        String interfaceId = textArg(args, "interfaceId");
        String keyword = textArg(args, "keyword");
        ChangeRecordQueryReq query = new ChangeRecordQueryReq();
        String filter = StringUtils.hasText(keyword) ? keyword : interfaceId;
        query.setChangeNo(filter);
        query.setPageNum(1);
        query.setPageSize(limitArg(args));
        List<ChangeRecordResp> records = changeRecordService.pageList(query).getRecords();
        if (records == null) {
            records = List.of();
        }
        List<Map<String, Object>> list = new ArrayList<>();
        for (ChangeRecordResp record : records) {
            Map<String, Object> view = new LinkedHashMap<>();
            view.put("id", record.getId());
            view.put("changeNo", record.getChangeNo());
            view.put("summary", record.getSummary());
            view.put("changeType", record.getChangeType());
            view.put("breaking", record.getBreaking());
            view.put("status", record.getStatus());
            view.put("affectedApis", record.getAffectedApis());
            view.put("deployTime", record.getDeployTime());
            list.add(view);
        }
        return Map.of("filter", filter == null ? "" : filter, "items", list, "count", list.size());
    }

    /**
     * 查运维手册：有 id 则查详情（含全文）；否则按标题关键字分页查摘要。
     */
    private Map<String, Object> getRunbook(JsonNode args) {
        Long id = longArg(args, "id");
        if (id != null) {
            return Map.of("runbook", toRunbookView(opsRunbookService.getDetail(id), true));
        }
        String keyword = textArg(args, "keyword");
        if (!StringUtils.hasText(keyword)) {
            throw new BusinessException(1001, "请至少提供 id 或 keyword 之一");
        }
        OpsRunbookQueryReq query = new OpsRunbookQueryReq();
        query.setTitle(keyword);
        query.setPageNum(1);
        query.setPageSize(limitArg(args));
        List<OpsRunbookResp> records = opsRunbookService.pageList(query).getRecords();
        if (records == null) {
            records = List.of();
        }
        List<Map<String, Object>> list = new ArrayList<>();
        for (OpsRunbookResp record : records) {
            list.add(toRunbookView(record, false));
        }
        return Map.of("keyword", keyword, "items", list, "count", list.size());
    }

    private Map<String, Object> toInterfaceView(InterfaceArchiveResp r) {
        Map<String, Object> view = new LinkedHashMap<>();
        view.put("id", r.getId());
        view.put("interfaceId", r.getInterfaceId());
        view.put("name", r.getName());
        view.put("method", r.getMethod());
        view.put("path", r.getPath());
        view.put("module", r.getModule());
        view.put("summary", r.getSummary());
        view.put("detailRules", r.getDetailRules());
        view.put("relatedTables", r.getRelatedTables());
        view.put("owner", r.getOwner());
        view.put("status", r.getStatus());
        return view;
    }

    private Map<String, Object> toRunbookView(OpsRunbookResp r, boolean withContent) {
        Map<String, Object> view = new LinkedHashMap<>();
        view.put("id", r.getId());
        view.put("title", r.getTitle());
        view.put("category", r.getCategory());
        view.put("severity", r.getSeverity());
        view.put("owner", r.getOwner());
        if (withContent) {
            view.put("content", r.getContent());
        }
        return view;
    }

    private static String textArg(JsonNode args, String name) {
        if (args == null || !args.hasNonNull(name)) {
            return null;
        }
        String value = args.get(name).asText();
        return StringUtils.hasText(value) ? value.trim() : null;
    }

    private static Long longArg(JsonNode args, String name) {
        if (args == null || !args.hasNonNull(name)) {
            return null;
        }
        JsonNode node = args.get(name);
        if (node.isIntegralNumber()) {
            return node.asLong();
        }
        String text = node.asText();
        if (!StringUtils.hasText(text)) {
            return null;
        }
        try {
            return Long.parseLong(text.trim());
        } catch (NumberFormatException e) {
            throw new BusinessException(1001, "参数 " + name + " 必须是数字：" + text);
        }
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
