package com.trace.system.platform;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.config.AgentPlatformProperties;
import com.trace.system.security.AuthContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import java.io.ByteArrayOutputStream;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * PlatformProxyController 单测：bizKey / userId URL 编码与未登录拦截，不发起网络请求。
 */
class PlatformProxyControllerTest {

    @AfterEach
    void tearDown() {
        AuthContext.clear();
    }

    @Test
    void should_url_encode_biz_key_and_user_id_in_sessions_query() throws Exception {
        String bizKey = "agent platform/测试";
        String query = PlatformProxyController.buildSessionsQuery("user 1", bizKey, 50);
        assertThat(query).startsWith("?limit=50");
        assertThat(query).doesNotContain(" ");
        assertThat(query).contains("userId=" + urlEncode("user 1"));
        assertThat(query).contains("bizKey=" + urlEncode(bizKey));
        assertThat(decodeParam(query, "bizKey")).isEqualTo(bizKey);
        assertThat(decodeParam(query, "userId")).isEqualTo("user 1");
    }

    @Test
    void should_omit_blank_biz_key_and_build_session_messages_query() throws Exception {
        String noBiz = PlatformProxyController.buildSessionsQuery(null, null, 5000);
        assertThat(noBiz).isEqualTo("?limit=200");

        String msgQuery = PlatformProxyController.buildSessionMessagesQuery("agent-platform", 100);
        assertThat(msgQuery).contains("limit=100");
        assertThat(decodeParam(msgQuery, "bizKey")).isEqualTo("agent-platform");

        String msgNoBiz = PlatformProxyController.buildSessionMessagesQuery("  ", 1000);
        assertThat(msgNoBiz).isEqualTo("?limit=500");
    }

    @Test
    void should_encode_delete_sessions_query_and_guard_auth_and_biz_key() {
        String bizKey = "agent platform/测试";
        assertThat(PlatformProxyController.buildDeleteSessionsQuery(bizKey)).isEqualTo("?bizKey=" + urlEncode(bizKey));

        PlatformProxyController controller = new PlatformProxyController(new AgentPlatformProperties(), new ObjectMapper());
        // 未登录 401
        assertThat(controller.deleteSessions("agent-platform").getStatusCode().value()).isEqualTo(401);
        // 已登录但缺少 bizKey 400（在转发前拦截，不发网络请求）
        AuthContext.set(new AuthContext.AuthUser(42L, "zhangsan", "admin", System.currentTimeMillis() + 60000));
        assertThat(controller.deleteSessions("  ").getStatusCode().value()).isEqualTo(400);
    }

    @Test
    void should_build_feedback_path_and_guard_auth_without_network() {
        assertThat(PlatformProxyController.buildFeedbackPath("run_abc")).isEqualTo("/api/v1/agent/runs/run_abc/feedback");
        PlatformProxyController controller = new PlatformProxyController(new AgentPlatformProperties(), new ObjectMapper());
        ResponseEntity<String> resp = controller.runFeedback("run_abc", Map.of("rating", 1));
        assertThat(resp.getStatusCode().value()).isEqualTo(401);
    }

    @Test
    void should_build_approval_decide_path_and_guard_auth_without_network() {
        assertThat(PlatformProxyController.buildApprovalDecidePath("appr_1", true, null))
                .isEqualTo("/api/v1/agent/approvals/appr_1/decide?approve=true");
        assertThat(PlatformProxyController.buildApprovalDecidePath("appr_1", false, "参数不对"))
                .contains("/decide?approve=false&note=");
        PlatformProxyController controller = new PlatformProxyController(new AgentPlatformProperties(), new ObjectMapper());
        ResponseEntity<String> resp = controller.decideApproval("appr_1", true, null);
        assertThat(resp.getStatusCode().value()).isEqualTo(401);
    }

    @Test
    void should_reject_unauthenticated_requests_without_network_call() {
        PlatformProxyController controller = new PlatformProxyController(new AgentPlatformProperties(), new ObjectMapper());
        ResponseEntity<String> resp = controller.sessionMessages("s-1", 100, "agent-platform");
        assertThat(resp.getStatusCode().value()).isEqualTo(401);
    }

    @Test
    void should_build_regenerate_path_and_guard_auth_without_network() {
        assertThat(PlatformProxyController.buildRegeneratePath("run_abc"))
                .isEqualTo("/api/v1/agent/runs/run_abc/regenerate");
        PlatformProxyController controller = new PlatformProxyController(new AgentPlatformProperties(), new ObjectMapper());
        ResponseEntity<StreamingResponseBody> resp = controller.regenerateRun("run_abc", Map.of());
        assertThat(resp.getStatusCode().value()).isEqualTo(401);
    }

    private static String urlEncode(String s) {
        return URLEncoder.encode(s, StandardCharsets.UTF_8);
    }

    private static String decodeParam(String query, String key) throws Exception {
        for (String part : query.substring(1).split("&")) {
            int idx = part.indexOf('=');
            if (idx > 0 && part.substring(0, idx).equals(key)) {
                return URLDecoder.decode(part.substring(idx + 1), StandardCharsets.UTF_8);
            }
        }
        throw new IllegalStateException("未找到参数 " + key + " in " + query);
    }

    @Test
    void should_guard_attachment_and_push_endpoints_without_network() {
        PlatformProxyController controller = new PlatformProxyController(new AgentPlatformProperties(), new ObjectMapper());
        assertThat(controller.pushStream().getStatusCode().value()).isEqualTo(401);
        assertThat(controller.uploadAttachment("ses_1", null).getStatusCode().value()).isEqualTo(401);
        assertThat(controller.listAttachments("ses_1").getStatusCode().value()).isEqualTo(401);
        assertThat(controller.deleteAttachment("ses_1", "att_1").getStatusCode().value()).isEqualTo(401);
        assertThat(PlatformProxyController.buildAttachmentPath("ses_1"))
                .isEqualTo("/api/v1/agent/sessions/ses_1/attachments");
        assertThat(PlatformProxyController.buildPushStreamPath()).isEqualTo("/api/v1/platform/push/stream");
    }

    @Test
    void should_write_sse_error_frame_when_platform_unreachable_instead_of_500() throws Exception {
        AuthContext.set(new AuthContext.AuthUser(1L, "tester", "admin", System.currentTimeMillis() + 60000));
        AgentPlatformProperties props = new AgentPlatformProperties();
        props.setBaseUrl("http://127.0.0.1:1");
        props.setApiKey("trace-test-key");
        props.setUserJwtSecret("0123456789abcdef0123456789abcdef");
        PlatformProxyController controller = new PlatformProxyController(props, new ObjectMapper());
        ResponseEntity<StreamingResponseBody> resp = controller.runs(Map.of("input", "用户列表"));
        assertThat(resp.getStatusCode().value()).isEqualTo(200);
        java.io.ByteArrayOutputStream out = new ByteArrayOutputStream();
        resp.getBody().writeTo(out);
        String body = out.toString(StandardCharsets.UTF_8);
        assertThat(body).startsWith("data: ").contains("\"error\"").contains("\"message\"");
    }

    @Test
    void should_build_tasks_url_and_read_timeout_without_network() {
        AgentPlatformProperties props = new AgentPlatformProperties();
        props.setConnectTimeoutMs(3000);
        assertThat(PlatformProxyController.platformTasksUrl("http://localhost:8090/"))
                .isEqualTo("http://localhost:8090/api/v1/agent/tasks");
        assertThat(PlatformProxyController.tasksReadTimeoutMs(props)).isEqualTo(180000);

        props.setConnectTimeoutMs(5000);
        assertThat(PlatformProxyController.tasksReadTimeoutMs(props)).isEqualTo(300000);
    }

    @Test
    void should_reject_unauthenticated_tasks_request_without_network_call() {
        PlatformProxyController controller = new PlatformProxyController(new AgentPlatformProperties(), new ObjectMapper());
        ResponseEntity<String> resp = controller.tasks(Map.of("input", "补全档案", "taskType", "complete"));
        assertThat(resp.getStatusCode().value()).isEqualTo(401);
    }

    @Test
    void should_extract_platform_error_message_for_client_retry() {
        ObjectMapper om = new ObjectMapper();
        assertThat(PlatformProxyController.extractErrorMessage(
                "{\"message\":\"sessionId所属bizKey不一致，请为新业务维度新建会话\"}", 400, om))
                .contains("bizKey不一致");
        assertThat(PlatformProxyController.extractErrorMessage("not-json", 502, om))
                .contains("502");
        assertThat(PlatformProxyController.extractErrorMessage("", 500, om))
                .contains("500");
    }
}