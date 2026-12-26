package com.trace.system.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import com.trace.system.common.ResultCode;
import com.trace.system.config.AgentPlatformProperties;
import com.trace.system.dto.KnowledgeFeedItem;
import com.trace.system.dto.sync.UserDataItem;
import com.trace.system.exception.BusinessException;
import com.trace.system.mapper.UserDataStoreMapper;
import com.trace.system.security.AuthContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * ProjectKnowledgeFeedService 单测：业务档案知识条目构建与平台知识同步 HTTP 契约。
 */
class ProjectKnowledgeFeedServiceTest {

    private final ObjectMapper objectMapper = new ObjectMapper();
    private HttpServer server;
    private AgentPlatformProperties props;
    private ProjectKnowledgeFeedService service;
    private final List<CapturedRequest> requests = new CopyOnWriteArrayList<>();

    @BeforeEach
    void setUp() throws Exception {
        ObjectNode archivesRoot = buildArchives();
        ArrayNode projectsArray = buildProjects();
        UserDataStoreMapper mapper = mock(UserDataStoreMapper.class);
        when(mapper.selectByKey("trace-user-archives")).thenReturn(new UserDataItem(
                "trace-user-archives", archivesRoot.toString(), System.currentTimeMillis()));
        when(mapper.selectByKey("trace-user-projects")).thenReturn(new UserDataItem(
                "trace-user-projects", projectsArray.toString(), System.currentTimeMillis()));
        ProjectArchiveStore store = new ProjectArchiveStore(mapper, objectMapper);

        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/api/v1/agent/knowledge/sync", this::handleSync);
        server.start();

        props = new AgentPlatformProperties();
        props.setBaseUrl("http://127.0.0.1:" + server.getAddress().getPort() + "/");
        props.setApiKey("platform-api-key");
        props.setTenantId("tenant-1");
        props.setAppId("trace-app");
        service = new ProjectKnowledgeFeedService(store, props, objectMapper);
    }

    @AfterEach
    void tearDown() {
        AuthContext.clear();
        if (server != null) {
            server.stop(0);
        }
    }

    @Test
    void should_build_knowledge_feed_items_preserving_ids_routes_and_types() {
        List<KnowledgeFeedItem> items = service.buildItems("agent-platform");
        assertThat(items).isNotEmpty();
        for (KnowledgeFeedItem item : items) {
            assertThat(item.getTitle()).isNotBlank();
            assertThat(item.getContent()).isNotBlank();
            assertThat(item.getUrl()).startsWith("/projects/agent-platform");
        }

        // 重复术语按原分块键去重
        assertThat(items.stream().filter(i -> "BizKey".equals(i.getTitle())).count()).isEqualTo(1);

        KnowledgeFeedItem iface = items.stream()
                .filter(i -> "创建智能体".equals(i.getTitle()))
                .findFirst().orElseThrow();
        assertThat(iface.getContent().split("\n")[0]).isEqualTo("接口编号：API-ADMIN-001");
        assertThat(iface.getContent()).contains("detailRules", "tenantId", "string");
        assertThat(iface.getUrl()).isEqualTo("/projects/agent-platform/interfaces?open=API-ADMIN-001");

        KnowledgeFeedItem change = items.stream()
                .filter(i -> i.getContent().startsWith("变更编号："))
                .findFirst().orElseThrow();
        assertThat(change.getContent().split("\n")[0]).isEqualTo("变更编号：CHG-AP-001");
        assertThat(change.getContent()).contains("a.java", "API-ADMIN-001");
        assertThat(change.getUrl()).isEqualTo("/projects/agent-platform/changes?open=CHG-AP-001");

        KnowledgeFeedItem table = items.stream()
                .filter(i -> i.getContent().startsWith("表名："))
                .findFirst().orElseThrow();
        assertThat(table.getContent()).contains("ag_agent", "关联接口", "API-ADMIN-001");
        assertThat(table.getUrl()).isEqualTo("/projects/agent-platform/architecture?open=TABLE-ag_agent");

        List<KnowledgeFeedItem> runbookParts = items.stream()
                .filter(i -> "超长故障手册".equals(i.getTitle()))
                .toList();
        assertThat(runbookParts.size()).isGreaterThanOrEqualTo(2);
        for (KnowledgeFeedItem part : runbookParts) {
            assertThat(part.getContent()).contains("超长故障手册");
            assertThat(part.getContent().length()).isLessThanOrEqualTo(4000);
            assertThat(part.getUrl()).isEqualTo("/projects/agent-platform/ops?open=502");
        }

        assertThat(items).anyMatch(i -> i.getContent().contains("对话执行链路")
                || i.getContent().contains("从提问到工具回调"));
        assertThat(items).noneMatch(i -> i.getContent().contains("假分组链路") || i.getContent().contains("无接口假链路"));
        assertThat(service.buildItems("unknown-project")).isEmpty();
        assertThat(service.buildItems("")).isEmpty();
        assertThat(service.buildItems(null)).isEmpty();
    }

    @Test
    void should_post_sync_contract_with_headers_and_only_title_content_url() throws Exception {
        AuthContext.set(new AuthContext.AuthUser(42L, "zhangsan", "user", System.currentTimeMillis() + 60000));

        Map<String, Object> result = service.syncProject("agent-platform");

        assertThat(result.get("chunks")).isEqualTo(16);
        assertThat(result.get("documentId")).isEqualTo("kb_test");
        assertThat(requests).hasSize(1);
        CapturedRequest req = requests.get(0);
        assertThat(req.headers.getFirst("Authorization")).isEqualTo("Bearer platform-api-key");
        assertThat(req.headers.getFirst("Content-Type")).startsWith("application/json");
        assertThat(req.headers.getFirst("Accept")).isEqualTo("application/json");
        assertThat(req.headers.getFirst("X-Tenant-Id")).isEqualTo("tenant-1");
        assertThat(req.headers.getFirst("X-App-Id")).isEqualTo("trace-app");
        assertThat(req.headers.getFirst("X-User-Id")).isEqualTo("42");

        JsonNode body = objectMapper.readTree(req.body);
        assertThat(body.path("bizKey").asText()).isEqualTo("agent-platform");
        assertThat(body.path("name").asText()).isEqualTo("通用Agent平台 知识库");
        JsonNode items = body.path("items");
        assertThat(items.isArray()).isTrue();
        assertThat(items.size()).isEqualTo(service.buildItems("agent-platform").size());
        for (JsonNode item : items) {
            assertThat(item.size()).isEqualTo(3);
            assertThat(item.hasNonNull("title")).isTrue();
            assertThat(item.hasNonNull("content")).isTrue();
            assertThat(item.hasNonNull("url")).isTrue();
        }
    }

    @Test
    void should_omit_user_header_when_anonymous_and_clear_with_empty_items() throws Exception {
        Map<String, Object> cleared = service.clearProject("agent-platform");
        assertThat(cleared.get("chunks")).isEqualTo(16);
        assertThat(requests).hasSize(1);
        CapturedRequest req = requests.get(0);
        assertThat(req.headers.getFirst("X-User-Id")).isNull();
        JsonNode body = objectMapper.readTree(req.body);
        assertThat(body.path("bizKey").asText()).isEqualTo("agent-platform");
        assertThat(body.path("items").isArray()).isTrue();
        assertThat(body.path("items").isEmpty()).isTrue();

        assertThatThrownBy(() -> service.syncProject("  "))
                .isInstanceOf(BusinessException.class)
                .extracting(e -> ((BusinessException) e).getCode())
                .isEqualTo(ResultCode.PARAM_VALIDATE_FAILED.getCode());
        assertThatThrownBy(() -> service.clearProject(null))
                .isInstanceOf(BusinessException.class)
                .extracting(e -> ((BusinessException) e).getCode())
                .isEqualTo(ResultCode.PARAM_VALIDATE_FAILED.getCode());
        assertThat(requests).hasSize(1);
    }

    @Test
    void should_throw_business_exception_with_status_and_truncated_body_on_http_500() {
        assertThatThrownBy(() -> service.syncProject("water-kb-rag"))
                .isInstanceOf(BusinessException.class)
                .extracting(e -> ((BusinessException) e).getCode())
                .isEqualTo(ResultCode.RAG_CALL_FAILED.getCode());
        assertThatThrownBy(() -> service.syncProject("water-kb-rag"))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("500")
                .satisfies(e -> assertThat(e.getMessage()).contains("x".repeat(200)).doesNotContain("x".repeat(201)));
    }

    @Test
    void should_continue_sync_all_when_one_project_fails() {
        Map<String, Object> summary = service.syncAll();

        assertThat(summary.get("totalProjects")).isEqualTo(3);
        assertThat(summary.get("succeeded")).isEqualTo(2);
        assertThat((List<?>) summary.get("results")).hasSize(2);
        @SuppressWarnings("unchecked")
        Map<String, String> errors = (Map<String, String>) summary.get("errors");
        assertThat(errors).containsOnlyKeys("water-kb-rag");
        assertThat(errors.get("water-kb-rag")).contains("500");
    }

    private void handleSync(HttpExchange exchange) throws IOException {
        String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
        requests.add(new CapturedRequest(exchange.getRequestHeaders(), body));
        JsonNode json = objectMapper.readTree(body);
        String bizKey = json.path("bizKey").asText();
        int status = "water-kb-rag".equals(bizKey) ? 500 : 200;
        String response = status == 200
                ? "{\"status\":200,\"data\":{\"bizKey\":\"" + bizKey + "\",\"documentId\":\"kb_test\",\"chunks\":16,\"elapsedMs\":5}}"
                : "x".repeat(250);
        byte[] bytes = response.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json");
        exchange.sendResponseHeaders(status, bytes.length);
        exchange.getResponseBody().write(bytes);
        exchange.close();
    }

    private record CapturedRequest(Headers headers, String body) {
    }

    private static ObjectNode buildArchives() {
        ObjectMapper om = new ObjectMapper();
        String longRunbookContent = "当回调接口持续返回 401 时，检查共享密钥与时钟偏移。".repeat(250);
        String json = """
                {
                  "agent-platform": {
                    "interfaces": [
                      {
                        "id": 11, "interfaceId": "API-ADMIN-001", "name": "创建智能体",
                        "path": "/api/v1/agents", "method": "POST", "module": "智能体管理",
                        "summary": "创建智能体应用并初始化配置", "detailRules": "接口必须校验 tenantId 与 projectCode",
                        "calls": ["AgentService.create"], "calledBy": ["AgentController.create"],
                        "relatedTables": ["ag_agent"],
                        "fields": [
                          {"name": "tenantId", "type": "string", "required": true, "description": "租户ID"},
                          {"name": "agentName", "type": "string", "required": false, "description": "名称"}
                        ],
                        "owner": "张三", "status": "已发布", "sourceFile": "src/main/java/AgentController.java"
                      }
                    ],
                    "changes": [
                      {
                        "id": 21, "projectCode": "agent-platform", "changeNo": "CHG-AP-001",
                        "summary": "新增回调 HMAC 验签", "changeType": "feat", "reason": "防止伪造回调",
                        "author": "张三", "commitHash": "9f8e7d6", "branch": "main", "status": "已发布",
                        "breaking": false, "affectedApis": ["API-ADMIN-001"], "changedFiles": ["a.java", "b.java"],
                        "notes": "需同步配置密钥", "createdAt": "2026-12-20T10:00:00"
                      }
                    ],
                    "runbooks": [
                      {"id": 501, "title": "回调失败处理手册", "content": "先查签名再查网络", "category": "故障", "severity": "P1", "owner": "运维", "projectCode": "agent-platform"},
                      {"id": 502, "title": "超长故障手册", "content": "__LONG_RB__", "category": "故障", "severity": "P0", "owner": "运维", "projectCode": "agent-platform"}
                    ],
                    "flows": [
                      {"id": "flow-real-1", "name": "真实业务链路", "summary": "创建到发布", "steps": [{"label": "创建", "desc": "创建智能体", "interfaceId": "API-ADMIN-001"}]},
                      {"id": "flow-group-9", "name": "假分组链路", "summary": "导入器生成", "steps": [{"label": "页面1", "desc": "页面/a"}]},
                      {"id": "flow-fake-2", "name": "无接口假链路", "summary": "无真实接口", "steps": [{"label": "步骤", "desc": "无接口"}]}
                    ]
                  }
                }
                """.replace("__LONG_RB__", longRunbookContent);
        try {
            return (ObjectNode) om.readTree(json);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static ArrayNode buildProjects() {
        ObjectMapper om = new ObjectMapper();
        String json = """
                [
                  {
                    "id": 1, "projectCode": "agent-platform", "projectName": "通用Agent平台",
                    "description": "面向多业务系统接入的智能体运行平台", "owner": "平台组", "status": "active",
                    "techStack": ["Java", "Spring Boot"], "moduleCount": 2,
                    "modules": [
                      {"name": "工具回调", "desc": "CallbackToolClient 负责远程工具回调", "owner": "李四"},
                      {"name": "知识检索", "desc": "KnowledgeSearchTool 负责 RAG 检索", "owner": "王五"}
                    ],
                    "glossary": [
                      {"term": "BizKey", "meaning": "业务隔离键，用于多项目隔离"},
                      {"term": "BizKey", "meaning": "重复的术语条目"}
                    ],
                    "setupSteps": ["mvn spring-boot:run"], "dependencies": ["PostgreSQL", "Redis"],
                    "accessEntry": "http://localhost:8090",
                    "adrs": [{"code": "ADR-0001", "title": "采用 HMAC 验签", "decision": "HMAC-SHA256", "reason": "防重放防篡改"}],
                    "architecture": "Controller + Runtime + Callback",
                    "chains": [{"id": "chain-1", "name": "对话执行链路", "desc": "从提问到工具回调", "steps": ["用户提问", "模型推理", "工具执行"]}],
                    "frontendPages": [{"path": "/agents", "name": "智能体管理页", "sourceFile": "src/pages/Agents.vue", "apis": [{"method": "POST", "path": "/api/v1/agents", "interfaceId": "API-ADMIN-001"}]}],
                    "codeEvidence": [
                      {"topic": "回调签名", "term": "CallbackToolClient", "file": "src/runtime/CallbackToolClient.java", "line": 42, "snippet": "String sign = hmac(body);"},
                      {"topic": "回调签名", "term": "context", "file": "src/runtime/CallbackToolClient.java", "line": 55, "snippet": "request.context = context;"}
                    ],
                    "dataTables": [
                      {"name": "ag_agent", "desc": "智能体定义表", "module": "工具回调", "owner": "张三", "columns": 3,
                       "fields": [{"name": "id", "type": "bigint", "desc": "主键"}, {"name": "name", "type": "varchar", "desc": "名称"}]}
                    ]
                  },
                  {
                    "id": 2, "projectCode": "water-kb-rag", "projectName": "水利知识库",
                    "description": "水利行业知识检索，水利闸门调度ZZZ 相关业务", "techStack": ["Python"]
                  },
                  {
                    "id": 3, "projectCode": "third-project", "projectName": "第三个项目",
                    "description": "正常同步的第三个项目"
                  }
                ]
                """;
        try {
            return (ArrayNode) om.readTree(json);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
