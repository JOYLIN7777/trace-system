package com.trace.system.agenttool;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.config.AgentToolProperties;
import com.trace.system.dto.sync.UserDataItem;
import com.trace.system.mapper.SystemUserMapper;
import com.trace.system.mapper.UserDataStoreMapper;
import com.trace.system.service.ProjectArchiveStore;
import com.trace.system.service.ToolPermissionRegistry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 回调控制器单测：验签/真实用户/角色权限/工具路由与 context 项目隔离透传，不依赖数据库与Spring容器。
 */
class AgentToolCallbackControllerTest {

    private static final String SECRET = "unit-test-secret";

    private AgentToolCallbackVerifier verifier;
    private SystemUserMapper userMapper;
    private UserDataStoreMapper userDataStoreMapper;
    private AgentToolCallbackController controller;

    @BeforeEach
    void setUp() {
        AgentToolProperties props = new AgentToolProperties();
        props.setCallbackSecret(SECRET);
        ObjectMapper objectMapper = new ObjectMapper();
        verifier = new AgentToolCallbackVerifier(props, objectMapper);
        userMapper = mock(SystemUserMapper.class);
        userDataStoreMapper = mock(UserDataStoreMapper.class);
        when(userDataStoreMapper.selectByKey("trace-user-archives")).thenReturn(new UserDataItem(
                "trace-user-archives", archivesJson(), System.currentTimeMillis()));
        ProjectArchiveStore store = new ProjectArchiveStore(userDataStoreMapper, objectMapper);
        TraceAgentTools tools = new TraceAgentTools(store);
        AgentToolUserResolver resolver = new AgentToolUserResolver(userMapper, objectMapper);
        controller = new AgentToolCallbackController(verifier, resolver, tools);
    }

    @Test
    void should_return_interface_when_signature_and_user_valid() {
        when(userMapper.selectById(7L)).thenReturn(Map.of("id", 7L, "username", "dev", "role", "user", "status", "启用"));

        ResponseEntity<Map<String, Object>> response = invoke("trace_get_interface_detail",
                "{\"arguments\":{\"keyword\":\"退款\"},\"context\":{\"userId\":\"7\",\"toolCallId\":\"call_1\",\"projectCode\":\"agent-platform\"}}", null);

        assertThat(response.getStatusCode().value()).isEqualTo(200);
        assertThat(response.getBody().get("count")).isEqualTo(1);
        assertThat(response.getBody().get("projectCode")).isEqualTo("agent-platform");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> items = (List<Map<String, Object>>) response.getBody().get("items");
        assertThat(items.get(0).get("interfaceId")).isEqualTo("IF-012");
    }

    @Test
    void should_lock_project_from_callback_context_even_if_argument_spoofs_other_project() {
        when(userMapper.selectById(7L)).thenReturn(Map.of("id", 7L, "username", "dev", "role", "user", "status", "启用"));

        // context 携带 projectCode=agent-platform，模型 arguments 尝试指定 water-kb-rag 也不能越权
        ResponseEntity<Map<String, Object>> response = invoke("trace_get_interface_detail",
                "{\"arguments\":{\"projectCode\":\"water-kb-rag\",\"keyword\":\"退款\"},\"context\":{\"userId\":\"7\",\"projectCode\":\"agent-platform\",\"bizKey\":\"agent-platform\"}}", null);

        assertThat(response.getStatusCode().value()).isEqualTo(200);
        assertThat(response.getBody().get("projectCode")).isEqualTo("agent-platform");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> items = (List<Map<String, Object>>) response.getBody().get("items");
        assertThat(items).allMatch(i -> "agent-platform".equals(i.get("route").toString().split("/")[2]));

        // 切到 water-kb-rag 上下文则只能查到 water-kb-rag 的退款接口
        ResponseEntity<Map<String, Object>> water = invoke("trace_get_interface_detail",
                "{\"arguments\":{\"keyword\":\"退款\"},\"context\":{\"userId\":\"7\",\"bizKey\":\"water-kb-rag\"}}", null);
        assertThat(water.getStatusCode().value()).isEqualTo(200);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> waterItems = (List<Map<String, Object>>) water.getBody().get("items");
        assertThat(waterItems).hasSize(1);
        assertThat(waterItems.get(0).get("interfaceId")).isEqualTo("W-REFUND");
    }

    @Test
    void should_reject_when_signature_missing_or_invalid() {
        ResponseEntity<Map<String, Object>> response = controller.invoke("trace_get_interface_detail",
                null, null, null, null, "{}".getBytes(StandardCharsets.UTF_8));

        assertThat(response.getStatusCode().value()).isEqualTo(401);
        verify(userMapper, never()).selectById(any());
        verify(userDataStoreMapper, never()).selectByKey(any());
    }

    @Test
    void should_reject_unknown_or_disabled_user() {
        when(userMapper.selectById(8L)).thenReturn(Map.of("id", 8L, "username", "off", "role", "user", "status", "停用"));

        ResponseEntity<Map<String, Object>> response = invoke("trace_get_interface_detail",
                "{\"arguments\":{\"keyword\":\"x\"},\"context\":{\"userId\":\"8\"}}", null);

        assertThat(response.getStatusCode().value()).isEqualTo(403);
        verify(userDataStoreMapper, never()).selectByKey(any());
    }

    @Test
    void should_deny_when_role_not_permitted() {
        when(userMapper.selectById(7L)).thenReturn(Map.of("id", 7L, "username", "dev", "role", "user", "status", "启用"));
        TraceAgentTools baseTools = new TraceAgentTools(new ProjectArchiveStore(userDataStoreMapper, new ObjectMapper()));
        TraceAgentTools restrictive = new TraceAgentTools(new ProjectArchiveStore(userDataStoreMapper, new ObjectMapper())) {
            @Override
            public ToolPermissionRegistry.ToolPermission permissionOf(String toolName) {
                return new ToolPermissionRegistry.ToolPermission(toolName, "仅管理员", false, List.of("admin"));
            }
        };
        assertThat(baseTools.supports("trace_get_runbook")).isTrue();
        AgentToolUserResolver resolver = new AgentToolUserResolver(userMapper, new ObjectMapper());
        AgentToolCallbackController strictController = new AgentToolCallbackController(verifier, resolver, restrictive);

        String body = "{\"arguments\":{\"id\":5},\"context\":{\"userId\":\"7\"}}";
        String ts = String.valueOf(System.currentTimeMillis());
        String nonce = UUID.randomUUID().toString();
        byte[] raw = body.getBytes(StandardCharsets.UTF_8);
        ResponseEntity<Map<String, Object>> response = strictController.invoke("trace_get_runbook", ts, nonce,
                AgentToolCallbackVerifier.sign(SECRET, ts, nonce, raw), null, raw);

        assertThat(response.getStatusCode().value()).isEqualTo(403);
        // 同一工具管理员可以调用
        when(userMapper.selectById(1L)).thenReturn(Map.of("id", 1L, "username", "admin", "role", "admin", "status", "启用"));
        String adminBody = "{\"arguments\":{\"id\":5},\"context\":{\"userId\":\"1\"}}";
        byte[] adminRaw = adminBody.getBytes(StandardCharsets.UTF_8);
        String adminNonce = UUID.randomUUID().toString();
        ResponseEntity<Map<String, Object>> adminResponse = strictController.invoke("trace_get_runbook", ts, adminNonce,
                AgentToolCallbackVerifier.sign(SECRET, ts, adminNonce, adminRaw), null, adminRaw);
        assertThat(adminResponse.getStatusCode().value()).isEqualTo(200);
        assertThat(adminResponse.getBody().get("runbook")).isNotNull();
    }

    @Test
    void should_return_404_for_unknown_tool_name() {
        when(userMapper.selectById(7L)).thenReturn(Map.of("id", 7L, "username", "dev", "role", "user", "status", "启用"));

        ResponseEntity<Map<String, Object>> response = invoke("trace_delete_everything",
                "{\"arguments\":{},\"context\":{\"userId\":\"7\"}}", null);

        assertThat(response.getStatusCode().value()).isEqualTo(404);
    }

    @Test
    void should_list_changes_using_keyword_and_limit() {
        when(userMapper.selectById(7L)).thenReturn(Map.of("id", 7L, "username", "dev", "role", "user", "status", "启用"));

        ResponseEntity<Map<String, Object>> response = invoke("trace_list_recent_changes",
                "{\"arguments\":{\"interfaceId\":\"IF-012\",\"limit\":3},\"context\":{\"userId\":\"7\",\"projectCode\":\"agent-platform\"}}", null);

        assertThat(response.getStatusCode().value()).isEqualTo(200);
        assertThat(response.getBody().get("count")).isEqualTo(1);
        assertThat(response.getBody().get("filter")).isEqualTo("IF-012");
    }

    @Test
    void should_return_runbook_detail_with_content() {
        when(userMapper.selectById(1L)).thenReturn(Map.of("id", 1L, "username", "admin", "role", "admin", "status", "启用"));

        ResponseEntity<Map<String, Object>> response = invoke("trace_get_runbook",
                "{\"arguments\":{\"id\":5},\"context\":{\"userId\":\"1\",\"projectCode\":\"agent-platform\"}}", null);

        assertThat(response.getStatusCode().value()).isEqualTo(200);
        @SuppressWarnings("unchecked")
        Map<String, Object> view = (Map<String, Object>) response.getBody().get("runbook");
        assertThat(view.get("content").toString()).contains("对账任务日志");
    }

    @Test
    void should_resolve_user_from_token_when_context_user_id_missing() {
        when(userMapper.selectById(9L)).thenReturn(Map.of("id", 9L, "username", "u9", "role", "user", "status", "启用"));
        String token = "eyJhbGciOiJIUzI1NiJ9." + Base64.getUrlEncoder().withoutPadding()
                .encodeToString("{\"sub\":\"9\",\"roles\":[\"DEV\"]}".getBytes(StandardCharsets.UTF_8)) + ".sig";

        ResponseEntity<Map<String, Object>> response = invoke("trace_list_recent_changes",
                "{\"arguments\":{\"keyword\":\"退款\"},\"context\":{}}", token);

        assertThat(response.getStatusCode().value()).isEqualTo(200);
        assertThat(response.getBody().get("filter")).isEqualTo("退款");
        assertThat(response.getBody().get("count")).isEqualTo(1);
    }

    private ResponseEntity<Map<String, Object>> invoke(String toolName, String body, String userToken) {
        String ts = String.valueOf(System.currentTimeMillis());
        String nonce = UUID.randomUUID().toString();
        byte[] raw = body.getBytes(StandardCharsets.UTF_8);
        String sig = AgentToolCallbackVerifier.sign(SECRET, ts, nonce, raw);
        return controller.invoke(toolName, ts, nonce, sig, userToken, raw);
    }

    private static String archivesJson() {
        return """
                {
                  "agent-platform": {
                    "interfaces": [
                      {"id": 11, "interfaceId": "IF-012", "name": "退款申请", "path": "/api/v1/refund/apply", "method": "POST"}
                    ],
                    "changes": [
                      {"id": 1, "projectCode": "agent-platform", "changeNo": "CHG-001", "summary": "退款接口增加幂等校验", "affectedApis": ["IF-012"], "createdAt": "2026-12-20T10:00:00"},
                      {"id": 2, "projectCode": "agent-platform", "changeNo": "CHG-002", "summary": "无关改动", "affectedApis": ["OTHER"], "createdAt": "2026-12-19T10:00:00"}
                    ],
                    "runbooks": [
                      {"id": 5, "title": "退款对账失败处理手册", "content": "第一步：检查对账任务日志……", "category": "故障"}
                    ]
                  },
                  "water-kb-rag": {
                    "interfaces": [
                      {"id": 12, "interfaceId": "W-REFUND", "name": "水利退款接口", "path": "/kb/refund", "method": "POST"}
                    ],
                    "changes": [],
                    "runbooks": []
                  }
                }
                """;
    }
}
