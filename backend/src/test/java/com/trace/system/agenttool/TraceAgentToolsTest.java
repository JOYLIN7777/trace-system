package com.trace.system.agenttool;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.agenttool.AgentToolUserResolver.Caller;
import com.trace.system.dto.sync.UserDataItem;
import com.trace.system.exception.BusinessException;
import com.trace.system.mapper.UserDataStoreMapper;
import com.trace.system.service.ProjectArchiveStore;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * TraceAgentTools 单测：验证基于真实档案桶的项目隔离、参数兼容与空结果语义。
 */
class TraceAgentToolsTest {

    private static final Caller CALLER = new Caller(7L, "dev", "user");

    private ObjectMapper objectMapper;
    private TraceAgentTools tools;

    @BeforeEach
    void setUp() {
        objectMapper = new ObjectMapper();
        UserDataStoreMapper mapper = mock(UserDataStoreMapper.class);
        when(mapper.selectByKey("trace-user-archives")).thenReturn(new UserDataItem(
                "trace-user-archives", archivesJson(), System.currentTimeMillis()));
        when(mapper.selectByKey("trace-user-projects")).thenReturn(new UserDataItem(
                "trace-user-projects", projectsJson(), System.currentTimeMillis()));
        tools = new TraceAgentTools(new ProjectArchiveStore(mapper, objectMapper));
    }

    @Test
    void should_lock_context_project_and_ignore_argument_project_code() {
        JsonNode context = read("{\"projectCode\":\"agent-platform\",\"bizKey\":\"water-kb-rag\"}");
        Map<String, Object> result = tools.execute(TraceAgentTools.TOOL_GET_INTERFACE_DETAIL,
                read("{\"keyword\":\"API-ADMIN-001\",\"projectCode\":\"water-kb-rag\"}"), CALLER, context);

        assertThat(result.get("projectCode")).isEqualTo("agent-platform");
        List<Map<String, Object>> items = itemsOf(result);
        assertThat(items).hasSize(1);
        assertThat(items.get(0).get("name")).isEqualTo("创建智能体");
        assertThat(items.get(0).get("module")).isEqualTo("智能体管理");
        assertNoNullValues(items);

        // 切到 water-kb-rag 上下文，同名同 id 接口必须只返回水利项目的记录
        Map<String, Object> water = tools.execute(TraceAgentTools.TOOL_GET_INTERFACE_DETAIL,
                read("{\"interfaceId\":\"API-ADMIN-001\"}"), CALLER,
                read("{\"projectCode\":\"water-kb-rag\"}"));
        assertThat(water.get("projectCode")).isEqualTo("water-kb-rag");
        @SuppressWarnings("unchecked")
        Map<String, Object> view = (Map<String, Object>) water.get("interface");
        assertThat(view).isNotNull();
        assertThat(view.get("name")).isEqualTo("知识库上传");
        assertThat(view.get("projectCode")).isNull(); // view 字段按契约不含 projectCode 本身
        assertNoNullValues(view);

        // 变更与手册同样隔离
        Map<String, Object> changes = tools.execute(TraceAgentTools.TOOL_LIST_RECENT_CHANGES,
                read("{}"), CALLER, read("{\"projectCode\":\"water-kb-rag\"}"));
        assertThat(itemsOf(changes)).hasSize(1);
        assertThat(itemsOf(changes).get(0).get("changeNo")).isEqualTo("CHG-WATER-999");
        assertThat(changes.get("projectCode")).isEqualTo("water-kb-rag");
    }

    @Test
    void should_resolve_project_from_biz_key_when_project_code_absent() {
        Map<String, Object> changes = tools.execute(TraceAgentTools.TOOL_LIST_RECENT_CHANGES,
                read("{}"), CALLER, read("{\"bizKey\":\"water-kb-rag\"}"));
        assertThat(changes.get("projectCode")).isEqualTo("water-kb-rag");
        assertThat(itemsOf(changes)).hasSize(1);
        assertThat(itemsOf(changes).get(0).get("changeNo")).isEqualTo("CHG-WATER-999");

        // context 为 null 时兼容旧三参调用，聚合全部桶
        Map<String, Object> all = tools.execute(TraceAgentTools.TOOL_GET_INTERFACE_DETAIL,
                read("{\"limit\":20}"), CALLER, null);
        assertThat(itemsOf(all)).hasSize(5);

        Map<String, Object> via3Arg = tools.execute(TraceAgentTools.TOOL_GET_INTERFACE_DETAIL,
                read("{\"interfaceId\":\"API-ADMIN-001\"}"), CALLER);
        assertThat(via3Arg).isNotNull();
    }

    @Test
    void should_aggregate_all_buckets_when_project_not_specified_in_context() {
        Map<String, Object> result = tools.execute(TraceAgentTools.TOOL_GET_INTERFACE_DETAIL,
                read("{\"limit\":20}"), CALLER, read("{\"userId\":\"7\"}"));
        assertThat(itemsOf(result)).hasSize(5);

        Map<String, Object> runbooks = tools.execute(TraceAgentTools.TOOL_GET_RUNBOOK,
                read("{}"), CALLER, read("{}"));
        assertThat(itemsOf(runbooks).size()).isGreaterThanOrEqualTo(3);
    }

    @Test
    void should_match_interface_by_code_or_numeric_id_and_fallback_to_keyword() {
        JsonNode ctx = read("{\"projectCode\":\"agent-platform\"}");

        Map<String, Object> lowerCode = tools.execute(TraceAgentTools.TOOL_GET_INTERFACE_DETAIL,
                read("{\"interfaceId\":\"api-admin-001\"}"), CALLER, ctx);
        @SuppressWarnings("unchecked")
        Map<String, Object> v1 = (Map<String, Object>) lowerCode.get("interface");
        assertThat(v1.get("interfaceId")).isEqualTo("API-ADMIN-001");
        assertThat(lowerCode.get("projectCode")).isEqualTo("agent-platform");
        assertThat(v1.get("route")).isEqualTo("/projects/agent-platform/interfaces?open=API-ADMIN-001");
        assertThat(v1.get("fields").toString()).contains("name").contains("string");
        assertThat(v1.get("detailRules").toString()).contains("编码必须唯一");

        Map<String, Object> numeric = tools.execute(TraceAgentTools.TOOL_GET_INTERFACE_DETAIL,
                read("{\"interfaceId\":102}"), CALLER, ctx);
        assertThat(((Map<?, ?>) numeric.get("interface")).get("interfaceId")).isEqualTo("API-CHAT-002");

        Map<String, Object> numericText = tools.execute(TraceAgentTools.TOOL_GET_INTERFACE_DETAIL,
                read("{\"interfaceId\":\"102\"}"), CALLER, ctx);
        assertThat(((Map<?, ?>) numericText.get("interface")).get("interfaceId")).isEqualTo("API-CHAT-002");

        // 未精确命中编码时按关键字模糊匹配（命中 detailRules）
        Map<String, Object> fuzzy = tools.execute(TraceAgentTools.TOOL_GET_INTERFACE_DETAIL,
                read("{\"interfaceId\":\"编码必须唯一\"}"), CALLER, ctx);
        assertThat(itemsOf(fuzzy)).hasSize(1);
        assertThat(itemsOf(fuzzy).get(0).get("interfaceId")).isEqualTo("API-ADMIN-001");

        // keyword 匹配其它项目才有的词，锁定 agent-platform 时不能返回水利数据
        Map<String, Object> cross = tools.execute(TraceAgentTools.TOOL_GET_INTERFACE_DETAIL,
                read("{\"keyword\":\"知识库上传\"}"), CALLER, ctx);
        assertThat(itemsOf(cross)).isEmpty();
        assertThat(cross.get("count")).isEqualTo(0);
        assertThat(cross.get("message")).isEqualTo("当前项目档案中未收录匹配的接口");
    }

    @Test
    void should_return_empty_items_with_message_on_interface_miss_without_500() {
        JsonNode ctx = read("{\"projectCode\":\"agent-platform\"}");
        for (String argJson : List.of("{\"interfaceId\":\"API-NOT-EXIST\"}", "{\"interfaceId\":\"999999\"}", "{\"interfaceId\":\"-abc\"}")) {
            assertThatCode(() -> {
                Map<String, Object> res = tools.execute(TraceAgentTools.TOOL_GET_INTERFACE_DETAIL,
                        read(argJson), CALLER, ctx);
                assertThat(res.get("interface")).isNull();
                assertThat(itemsOf(res)).isEmpty();
                assertThat(res.get("count")).isEqualTo(0);
                assertThat(res.get("message")).isNotNull();
                assertThat(res.get("projectCode")).isEqualTo("agent-platform");
                assertThat(res.get("keyword")).isNotNull();
            }).doesNotThrowAnyException();
        }

        // 无关键字无 interfaceId：返回当前项目前 limit 条清单
        Map<String, Object> list = tools.execute(TraceAgentTools.TOOL_GET_INTERFACE_DETAIL,
                read("{\"limit\":1}"), CALLER, ctx);
        assertThat(itemsOf(list)).hasSize(1);
        assertThat(itemsOf(list).get(0).get("route")).isNotNull();
    }

    @Test
    void should_list_changes_sorted_filtered_capped_and_without_diff() {
        JsonNode ctx = read("{\"projectCode\":\"agent-platform\"}");
        Map<String, Object> all = tools.execute(TraceAgentTools.TOOL_LIST_RECENT_CHANGES,
                read("{}"), CALLER, ctx);
        List<Map<String, Object>> items = itemsOf(all);
        assertThat(items).hasSize(3);
        assertThat(items.get(0).get("changeNo")).isEqualTo("CHG-2026-003");
        assertThat(items.get(1).get("changeNo")).isEqualTo("CHG-2026-002");
        assertThat(items.get(2).get("changeNo")).isEqualTo("CHG-2026-001");
        assertThat(items.get(2)).doesNotContainKey("diff");
        assertThat((List<?>) items.get(2).get("changedFiles")).hasSize(10);
        assertThat(items.get(2).get("route")).isEqualTo("/projects/agent-platform/changes?open=CHG-2026-001");
        assertNoNullValues(items);

        // interfaceId 过滤 affectedApis，且其它项目变更不混入
        Map<String, Object> filtered = tools.execute(TraceAgentTools.TOOL_LIST_RECENT_CHANGES,
                read("{\"interfaceId\":\"API-ADMIN-001\",\"limit\":20}"), CALLER, ctx);
        assertThat(itemsOf(filtered)).hasSize(1);
        assertThat(itemsOf(filtered).get(0).get("changeNo")).isEqualTo("CHG-2026-001");
        assertThat(filtered.get("filter")).isEqualTo("API-ADMIN-001");

        // keyword 优先于 interfaceId，limit 最大 20
        Map<String, Object> kwFirst = tools.execute(TraceAgentTools.TOOL_LIST_RECENT_CHANGES,
                read("{\"keyword\":\"超时\",\"interfaceId\":\"API-ADMIN-001\",\"limit\":100}"), CALLER, ctx);
        assertThat(itemsOf(kwFirst)).hasSize(1);
        assertThat(itemsOf(kwFirst).get(0).get("changeNo")).isEqualTo("CHG-2026-002");
        assertThat(kwFirst.get("filter")).isEqualTo("超时");

        Map<String, Object> empty = tools.execute(TraceAgentTools.TOOL_LIST_RECENT_CHANGES,
                read("{\"keyword\":\"完全不存在的变更词\"}"), CALLER, ctx);
        assertThat(empty.get("count")).isEqualTo(0);
        assertThat(empty.get("message")).isEqualTo("当前项目档案中未收录相关变更记录");
        assertNoNullValues(empty);
    }

    @Test
    void should_support_runbook_no_args_id_lookup_and_keyword_truncation() {
        JsonNode ctx = read("{\"projectCode\":\"agent-platform\"}");

        // 无参返回清单，不再抛异常
        Map<String, Object> list = tools.execute(TraceAgentTools.TOOL_GET_RUNBOOK, read("{}"), CALLER, ctx);
        List<Map<String, Object>> items = itemsOf(list);
        assertThat(items).hasSize(3);
        assertThat(items.stream().map(i -> i.get("title")).toList()).doesNotContain("水利知识库运维手册");
        assertNoNullValues(items);

        // id 查全文（且按当前项目隔离 id=301）
        Map<String, Object> detail = tools.execute(TraceAgentTools.TOOL_GET_RUNBOOK,
                read("{\"id\":301}"), CALLER, ctx);
        @SuppressWarnings("unchecked")
        Map<String, Object> rb = (Map<String, Object>) detail.get("runbook");
        assertThat(rb).isNotNull();
        assertThat(rb.get("title")).isEqualTo("智能体发布失败排查");
        assertThat(rb.get("content").toString()).contains("第二步检查数据库");
        assertThat(rb.get("route")).isNotNull();
        assertThat(detail.get("projectCode")).isEqualTo("agent-platform");

        // 未命中 id：runbook=null + message，不抛异常
        Map<String, Object> miss = tools.execute(TraceAgentTools.TOOL_GET_RUNBOOK,
                read("{\"id\":99999}"), CALLER, ctx);
        assertThat(miss).containsKey("runbook");
        assertThat(miss.get("runbook")).isNull();
        assertThat(miss.get("message")).isEqualTo("当前项目未找到该运维手册");
        assertThat(miss.get("projectCode")).isEqualTo("agent-platform");

        // keyword 匹配 title/category/content，content 截断到 400 字
        Map<String, Object> byKeyword = tools.execute(TraceAgentTools.TOOL_GET_RUNBOOK,
                read("{\"keyword\":\"长时间\"}"), CALLER, ctx);
        assertThat(itemsOf(byKeyword)).hasSize(1);
        assertThat(itemsOf(byKeyword).get(0).get("content").toString()).hasSize(400);

        Map<String, Object> byCategory = tools.execute(TraceAgentTools.TOOL_GET_RUNBOOK,
                read("{\"keyword\":\"部署\"}"), CALLER, ctx);
        assertThat(itemsOf(byCategory)).hasSize(1);
    }

    @Test
    void should_handle_sparse_items_unknown_project_and_unknown_tool_safely() {
        JsonNode sparseCtx = read("{\"projectCode\":\"sparse-proj\"}");
        Map<String, Object> sparse = tools.execute(TraceAgentTools.TOOL_GET_INTERFACE_DETAIL,
                read("{\"interfaceId\":\"SPARSE-1\"}"), CALLER, sparseCtx);
        assertThat(sparse.get("interface")).isNotNull();
        assertNoNullValues(sparse);

        JsonNode unknown = read("{\"projectCode\":\"no-such-project\"}");
        assertThat(itemsOf(tools.execute(TraceAgentTools.TOOL_GET_INTERFACE_DETAIL, read("{}"), CALLER, unknown))).isEmpty();
        assertThat(itemsOf(tools.execute(TraceAgentTools.TOOL_LIST_RECENT_CHANGES, read("{}"), CALLER, unknown))).isEmpty();
        assertThat(itemsOf(tools.execute(TraceAgentTools.TOOL_GET_RUNBOOK, read("{}"), CALLER, unknown))).isEmpty();

        assertThatThrownBy(() -> tools.execute("unknown_tool", read("{}"), CALLER, unknown))
                .isInstanceOf(BusinessException.class);
    }

    private static void assertNoNullValues(Object value) {
        if (value instanceof Map<?, ?> map) {
            for (Map.Entry<?, ?> entry : map.entrySet()) {
                assertThat(entry.getValue()).as("key=%s 不应为 null", entry.getKey()).isNotNull();
                assertNoNullValues(entry.getValue());
            }
        } else if (value instanceof List<?> list) {
            for (Object item : list) {
                assertThat(item).isNotNull();
                assertNoNullValues(item);
            }
        }
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> itemsOf(Map<String, Object> result) {
        Object items = result.get("items");
        assertThat(items).isInstanceOf(List.class);
        return (List<Map<String, Object>>) items;
    }

    private JsonNode read(String json) {
        try {
            return objectMapper.readTree(json);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static String archivesJson() {
        String longContent = "部署步骤说明。".repeat(80); // 560 字
        return """
                {
                  "agent-platform": {
                    "interfaces": [
                      {
                        "id": 101, "interfaceId": "API-ADMIN-001", "name": "创建智能体",
                        "path": "/api/v1/agents", "method": "POST", "module": "智能体管理",
                        "summary": "创建一个新的智能体应用", "detailRules": "编码必须唯一，创建后默认草稿",
                        "calls": ["AgentService.create"], "calledBy": ["AgentController.create"],
                        "relatedTables": ["ag_agent"],
                        "fields": [
                          {"name": "name", "type": "string", "required": true, "description": "智能体名称"},
                          {"name": "model", "type": "string", "required": false, "description": "模型名称"}
                        ],
                        "owner": "张三", "status": "已发布", "sourceFile": "AgentController.java"
                      },
                      {
                        "id": 102, "interfaceId": "API-CHAT-002", "name": "会话回调",
                        "path": "/api/v1/chat/callback", "method": "POST", "module": "会话",
                        "summary": "处理回调事件", "owner": "李四"
                      }
                    ],
                    "changes": [
                      {
                        "id": 201, "projectCode": "agent-platform", "changeNo": "CHG-2026-001",
                        "summary": "智能体创建增加编码唯一校验", "changeType": "feat", "reason": "避免重复编码",
                        "author": "张三", "commitHash": "abc1234", "branch": "main",
                        "affectedApis": ["API-ADMIN-001"], "breaking": false, "notes": "无",
                        "status": "已发布", "createdAt": "2026-12-21T08:00:00",
                        "changedFiles": ["f1","f2","f3","f4","f5","f6","f7","f8","f9","f10","f11","f12"],
                        "diff": "VERY_LONG_DIFF_SHOULD_NOT_APPEAR"
                      },
                      {
                        "id": 202, "projectCode": "agent-platform", "changeNo": "CHG-2026-002",
                        "summary": "调整会话超时配置", "changeType": "fix", "reason": "超时太短",
                        "author": "李四", "commitHash": "def5678", "branch": "release",
                        "affectedApis": ["API-CHAT-002"], "breaking": true, "status": "已发布",
                        "createdAt": "2026-12-23T09:30:00"
                      },
                      {
                        "id": 203, "projectCode": "agent-platform", "changeNo": "CHG-2026-003",
                        "summary": "补充回调鉴权说明", "changeType": "docs", "reason": "文档同步",
                        "author": "王五", "createdAt": "2026-12-24T12:00:00"
                      }
                    ],
                    "runbooks": [
                      {"id": 301, "title": "智能体发布失败排查", "content": "第一步检查日志...第二步检查数据库...", "category": "故障", "severity": "P1", "owner": "运维组", "projectCode": "agent-platform"},
                      {"id": 302, "title": "长时间部署手册", "content": "__LONG_CONTENT__", "category": "部署", "severity": "P2", "owner": "运维组", "projectCode": "agent-platform"},
                      {"id": 303, "title": "模型密钥轮换", "content": "每月轮换密钥", "category": "安全", "severity": "P3", "owner": "安全组", "projectCode": "agent-platform"}
                    ],
                    "flows": []
                  },
                  "water-kb-rag": {
                    "interfaces": [
                      {"id": 101, "interfaceId": "API-ADMIN-001", "name": "知识库上传", "path": "/kb/upload", "method": "POST", "module": "知识库", "summary": "上传文档", "detailRules": "仅限pdf", "owner": "王五"},
                      {"id": 102, "interfaceId": "KB-QUERY-001", "name": "知识库检索", "path": "/kb/query", "method": "POST", "module": "知识库", "summary": "检索水利文档"}
                    ],
                    "changes": [
                      {"id": 901, "projectCode": "water-kb-rag", "changeNo": "CHG-WATER-999", "summary": "知识库向量维度升级", "changeType": "feat", "author": "王五", "commitHash": "waterhash", "affectedApis": ["KB-1"], "createdAt": "2026-12-24T10:00:00"}
                    ],
                    "runbooks": [
                      {"id": 301, "title": "水利知识库运维手册", "content": "水利专属内容", "category": "运维", "severity": "P1", "owner": "水利组", "projectCode": "water-kb-rag"}
                    ],
                    "flows": []
                  },
                  "sparse-proj": {
                    "interfaces": [{"id": 1, "interfaceId": "SPARSE-1"}]
                  }
                }
                """.replace("__LONG_CONTENT__", longContent);
    }

    private static String projectsJson() {
        return """
                [
                  {"id": 1, "projectCode": "agent-platform", "projectName": "通用Agent平台"},
                  {"id": 2, "projectCode": "water-kb-rag", "projectName": "水利知识库"}
                ]
                """;
    }
}
