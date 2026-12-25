package com.trace.system.agenttool;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.config.AgentToolProperties;
import com.trace.system.dto.req.ChangeRecordQueryReq;
import com.trace.system.dto.req.InterfaceArchiveQueryReq;
import com.trace.system.dto.req.OpsRunbookQueryReq;
import com.trace.system.dto.resp.ChangeRecordResp;
import com.trace.system.dto.resp.InterfaceArchiveResp;
import com.trace.system.dto.resp.OpsRunbookResp;
import com.trace.system.mapper.SystemUserMapper;
import com.trace.system.service.ChangeRecordService;
import com.trace.system.service.InterfaceArchiveService;
import com.trace.system.service.OpsRunbookService;
import com.trace.system.service.ToolPermissionRegistry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 回调控制器单测：验签/真实用户/角色权限/工具路由，不依赖数据库与Spring容器。
 */
class AgentToolCallbackControllerTest {

    private static final String SECRET = "unit-test-secret";

    private AgentToolCallbackVerifier verifier;
    private SystemUserMapper userMapper;
    private InterfaceArchiveService interfaceArchiveService;
    private ChangeRecordService changeRecordService;
    private OpsRunbookService opsRunbookService;
    private AgentToolCallbackController controller;

    @BeforeEach
    void setUp() {
        AgentToolProperties props = new AgentToolProperties();
        props.setCallbackSecret(SECRET);
        verifier = new AgentToolCallbackVerifier(props, new ObjectMapper());
        userMapper = mock(SystemUserMapper.class);
        interfaceArchiveService = mock(InterfaceArchiveService.class);
        changeRecordService = mock(ChangeRecordService.class);
        opsRunbookService = mock(OpsRunbookService.class);
        AgentToolUserResolver resolver = new AgentToolUserResolver(userMapper, new ObjectMapper());
        TraceAgentTools tools = new TraceAgentTools(interfaceArchiveService, changeRecordService, opsRunbookService);
        controller = new AgentToolCallbackController(verifier, resolver, tools);
    }

    @Test
    void should_return_interface_when_signature_and_user_valid() {
        when(userMapper.selectById(7L)).thenReturn(Map.of("id", 7L, "username", "dev", "role", "user", "status", "启用"));
        InterfaceArchiveResp resp = new InterfaceArchiveResp();
        resp.setId(11L);
        resp.setInterfaceId("IF-012");
        resp.setName("退款申请");
        resp.setMethod("POST");
        resp.setPath("/api/v1/refund/apply");
        when(interfaceArchiveService.pageList(any(InterfaceArchiveQueryReq.class))).thenAnswer(inv -> {
            InterfaceArchiveQueryReq q = inv.getArgument(0);
            assertThat(q.getInterfaceId()).isEqualTo("退款");
            assertThat(q.getPageSize()).isEqualTo(5);
            Page<InterfaceArchiveResp> page = new Page<>(1, 5);
            page.setRecords(List.of(resp));
            return page;
        });

        ResponseEntity<Map<String, Object>> response = invoke("trace_get_interface_detail",
                "{\"arguments\":{\"keyword\":\"退款\"},\"context\":{\"userId\":\"7\",\"toolCallId\":\"call_1\"}}", null);

        assertThat(response.getStatusCode().value()).isEqualTo(200);
        assertThat(response.getBody().get("count")).isEqualTo(1);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> items = (List<Map<String, Object>>) response.getBody().get("items");
        assertThat(items.get(0).get("interfaceId")).isEqualTo("IF-012");
    }

    @Test
    void should_reject_when_signature_missing_or_invalid() {
        ResponseEntity<Map<String, Object>> response = controller.invoke("trace_get_interface_detail",
                null, null, null, null, "{}".getBytes(StandardCharsets.UTF_8));

        assertThat(response.getStatusCode().value()).isEqualTo(401);
        verify(userMapper, never()).selectById(any());
    }

    @Test
    void should_reject_unknown_or_disabled_user() {
        when(userMapper.selectById(8L)).thenReturn(Map.of("id", 8L, "username", "off", "role", "user", "status", "停用"));

        ResponseEntity<Map<String, Object>> response = invoke("trace_get_interface_detail",
                "{\"arguments\":{\"keyword\":\"x\"},\"context\":{\"userId\":\"8\"}}", null);

        assertThat(response.getStatusCode().value()).isEqualTo(403);
        verify(interfaceArchiveService, never()).pageList(any());
    }

    @Test
    void should_deny_when_role_not_permitted() {
        // 角色权限与站内智能体同一口径（ToolPermissionRegistry）：目前3个只读工具user/admin都可用；
        // 这里用 spy 模拟注册表里出现一个仅admin可用的工具，验证角色校验分支生效
        when(userMapper.selectById(7L)).thenReturn(Map.of("id", 7L, "username", "dev", "role", "user", "status", "启用"));
        TraceAgentTools restrictive = new TraceAgentTools(interfaceArchiveService, changeRecordService, opsRunbookService) {
            @Override
            public ToolPermissionRegistry.ToolPermission permissionOf(String toolName) {
                return new ToolPermissionRegistry.ToolPermission(toolName, "仅管理员", false, List.of("admin"));
            }
        };
        AgentToolUserResolver resolver = new AgentToolUserResolver(userMapper, new ObjectMapper());
        AgentToolCallbackController strictController = new AgentToolCallbackController(verifier, resolver, restrictive);

        String body = "{\"arguments\":{\"id\":1},\"context\":{\"userId\":\"7\"}}";
        String ts = String.valueOf(System.currentTimeMillis());
        String nonce = java.util.UUID.randomUUID().toString();
        byte[] raw = body.getBytes(StandardCharsets.UTF_8);
        ResponseEntity<Map<String, Object>> response = strictController.invoke("trace_get_runbook", ts, nonce,
                AgentToolCallbackVerifier.sign(SECRET, ts, nonce, raw), null, raw);

        assertThat(response.getStatusCode().value()).isEqualTo(403);
        verify(opsRunbookService, never()).getDetail(any());
        // 同一工具管理员可以调用
        when(userMapper.selectById(1L)).thenReturn(Map.of("id", 1L, "username", "admin", "role", "admin", "status", "启用"));
        OpsRunbookResp runbook = new OpsRunbookResp();
        runbook.setId(1L);
        runbook.setTitle("手册");
        when(opsRunbookService.getDetail(1L)).thenReturn(runbook);
        String adminBody = "{\"arguments\":{\"id\":1},\"context\":{\"userId\":\"1\"}}";
        byte[] adminRaw = adminBody.getBytes(StandardCharsets.UTF_8);
        String adminNonce = java.util.UUID.randomUUID().toString();
        ResponseEntity<Map<String, Object>> adminResponse = strictController.invoke("trace_get_runbook", ts, adminNonce,
                AgentToolCallbackVerifier.sign(SECRET, ts, adminNonce, adminRaw), null, adminRaw);
        assertThat(adminResponse.getStatusCode().value()).isEqualTo(200);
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
        ChangeRecordResp record = new ChangeRecordResp();
        record.setChangeNo("CHG-2026-001");
        record.setSummary("退款接口增加幂等校验");
        record.setBreaking(Boolean.FALSE);
        when(changeRecordService.pageList(any(ChangeRecordQueryReq.class))).thenAnswer(inv -> {
            ChangeRecordQueryReq q = inv.getArgument(0);
            assertThat(q.getChangeNo()).isEqualTo("IF-012");
            assertThat(q.getPageSize()).isEqualTo(3);
            Page<ChangeRecordResp> page = new Page<>(1, 3);
            page.setRecords(List.of(record));
            return page;
        });

        ResponseEntity<Map<String, Object>> response = invoke("trace_list_recent_changes",
                "{\"arguments\":{\"interfaceId\":\"IF-012\",\"limit\":3},\"context\":{\"userId\":\"7\"}}", null);

        assertThat(response.getStatusCode().value()).isEqualTo(200);
        assertThat(response.getBody().get("count")).isEqualTo(1);
    }

    @Test
    void should_return_runbook_detail_with_content() {
        when(userMapper.selectById(1L)).thenReturn(Map.of("id", 1L, "username", "admin", "role", "admin", "status", "启用"));
        OpsRunbookResp runbook = new OpsRunbookResp();
        runbook.setId(5L);
        runbook.setTitle("退款对账失败处理手册");
        runbook.setContent("第一步：检查对账任务日志……");
        when(opsRunbookService.getDetail(5L)).thenReturn(runbook);

        ResponseEntity<Map<String, Object>> response = invoke("trace_get_runbook",
                "{\"arguments\":{\"id\":5},\"context\":{\"userId\":\"1\"}}", null);

        assertThat(response.getStatusCode().value()).isEqualTo(200);
        @SuppressWarnings("unchecked")
        Map<String, Object> view = (Map<String, Object>) response.getBody().get("runbook");
        assertThat(view.get("content").toString()).contains("对账任务日志");
    }

    @Test
    void should_resolve_user_from_token_when_context_user_id_missing() {
        when(userMapper.selectById(9L)).thenReturn(Map.of("id", 9L, "username", "u9", "role", "user", "status", "启用"));
        ChangeRecordQueryReq[] captured = new ChangeRecordQueryReq[1];
        when(changeRecordService.pageList(any(ChangeRecordQueryReq.class))).thenAnswer(inv -> {
            captured[0] = inv.getArgument(0);
            Page<ChangeRecordResp> page = new Page<>(1, 5);
            page.setRecords(List.of());
            return page;
        });
        String token = "eyJhbGciOiJIUzI1NiJ9." + java.util.Base64.getUrlEncoder().withoutPadding()
                .encodeToString("{\"sub\":\"9\",\"roles\":[\"DEV\"]}".getBytes(StandardCharsets.UTF_8)) + ".sig";

        ResponseEntity<Map<String, Object>> response = invoke("trace_list_recent_changes",
                "{\"arguments\":{\"keyword\":\"退款\"},\"context\":{}}", token);

        assertThat(response.getStatusCode().value()).isEqualTo(200);
        assertThat(captured[0]).isNotNull();
        assertThat(captured[0].getChangeNo()).isEqualTo("退款");
    }

    private ResponseEntity<Map<String, Object>> invoke(String toolName, String body, String userToken) {
        String ts = String.valueOf(System.currentTimeMillis());
        String nonce = java.util.UUID.randomUUID().toString();
        byte[] raw = body.getBytes(StandardCharsets.UTF_8);
        String sig = AgentToolCallbackVerifier.sign(SECRET, ts, nonce, raw);
        return controller.invoke(toolName, ts, nonce, sig, userToken, raw);
    }
}
