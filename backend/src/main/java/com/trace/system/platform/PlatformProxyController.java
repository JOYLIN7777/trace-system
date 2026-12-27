package com.trace.system.platform;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.config.AgentPlatformProperties;
import com.trace.system.security.AuthContext;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 通用Agent平台纯透传代理（无 Agent/LLM/会话/协议转换逻辑）。
 * <p>
 * 本系统作为未内置 Agent 的旧业务系统接入平台：只负责把已登录用户身份签成平台用户 JWT，
 * 将前端请求原样转发到平台 /api/v1/agent/runs，并把平台 SSE 字节流原样回传前端。
 * 平台负责编排、记忆、规则、工具回调与 client.action 事件；本系统只提供业务数据与页面。
 * </p>
 */
@Slf4j
@RestController
@RequestMapping("/api/v1/platform")
@RequiredArgsConstructor
public class PlatformProxyController {

    private final AgentPlatformProperties props;
    private final ObjectMapper objectMapper;

    @PostMapping(value = "/runs", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public ResponseEntity<StreamingResponseBody> runs(@RequestBody Map<String, Object> body) {
        AuthContext.AuthUser user = AuthContext.get();
        if (user == null) {
            return ResponseEntity.status(HttpServletResponse.SC_UNAUTHORIZED).build();
        }
        Map<String, Object> payload = new LinkedHashMap<>(body);
        payload.putIfAbsent("agentId", props.getAgentId());
        payload.putIfAbsent("stream", true);
        return proxySse("/api/v1/agent/runs", payload, user);
    }

    /**
     * 重新生成透传（平台 /api/v1/agent/runs/{runId}/regenerate，N-71 流式自纠）：基于源运行失败信号带约束重问，SSE 原样回传。
     */
    @PostMapping(value = "/runs/{runId}/regenerate", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public ResponseEntity<StreamingResponseBody> regenerateRun(@PathVariable String runId,
                                                               @RequestBody(required = false) Map<String, Object> body) {
        AuthContext.AuthUser user = AuthContext.get();
        if (user == null) {
            return ResponseEntity.status(HttpServletResponse.SC_UNAUTHORIZED).build();
        }
        return proxySse(buildRegeneratePath(runId), body == null ? new LinkedHashMap<>() : new LinkedHashMap<>(body), user);
    }

    static String buildRegeneratePath(String runId) {
        return "/api/v1/agent/runs/" + URLEncoder.encode(runId, StandardCharsets.UTF_8) + "/regenerate";
    }

    /**
     * 平台 SSE 纯字节透传：不做任何事件格式转换；平台不可达/异常/HTTP >=400 统一写标准 SSE 错误帧交前端处理，
     * 避免异常冒泡到 Spring MVC 后按 text/event-stream 写 JSON 失败导致空 500。
     */
    private ResponseEntity<StreamingResponseBody> proxySse(String platformPath, Map<String, Object> payload,
                                                           AuthContext.AuthUser user) {
        StreamingResponseBody stream = out -> {
            try {
                HttpURLConnection conn = (HttpURLConnection) URI.create(
                        props.getBaseUrl().replaceAll("/$", "") + platformPath).toURL().openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(props.getConnectTimeoutMs());
                conn.setReadTimeout(props.getReadTimeoutMs());
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setRequestProperty("Accept", "text/event-stream");
                conn.setRequestProperty("Authorization", "Bearer " + props.getApiKey());
                conn.setRequestProperty("X-User-Token", signUserJwt(user));
                // dev 环境未开启 verify-user-token 时，平台从 X-User-Id 读取用户主键；
                // 生产开启验签后与 JWT sub 一致，保证回调业务工具时身份可映射到 sys_user.id
                conn.setRequestProperty("X-User-Id", String.valueOf(user.id()));
                conn.setRequestProperty("X-Tenant-Id", props.getTenantId());
                conn.setRequestProperty("X-App-Id", props.getAppId());
                try (var os = conn.getOutputStream()) {
                    os.write(objectMapper.writeValueAsBytes(payload));
                }
                int status = conn.getResponseCode();
                if (status >= 400) {
                    InputStream errIn = conn.getErrorStream();
                    String err = errIn == null ? "" : new String(errIn.readAllBytes(), StandardCharsets.UTF_8);
                    conn.disconnect();
                    log.warn("平台代理返回错误：status={} body={}", status, err);
                    String message = extractErrorMessage(err, status, objectMapper);
                    out.write(sseErrorFrame(objectMapper, message, status).getBytes(StandardCharsets.UTF_8));
                    out.flush();
                    return;
                }
                // 纯字节级 SSE 透传：不做任何事件格式转换
                try (BufferedReader reader = new BufferedReader(
                        new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = reader.readLine()) != null) {
                        out.write((line + "\n").getBytes(StandardCharsets.UTF_8));
                        if (line.isEmpty()) {
                            out.flush();
                        }
                    }
                    out.flush();
                } finally {
                    conn.disconnect();
                }
            } catch (Exception e) {
                log.warn("平台SSE代理失败：{}", e.toString());
                try {
                    out.write(sseErrorFrame(objectMapper, "平台代理请求失败，请稍后重试", 502)
                            .getBytes(StandardCharsets.UTF_8));
                    out.flush();
                } catch (Exception ignored) {
                    // 客户端已断开或响应已提交，无法再写错误帧
                }
            }
        };
        return ResponseEntity.ok()
                .contentType(MediaType.TEXT_EVENT_STREAM)
                .cacheControl(CacheControl.noCache())
                .header(HttpHeaders.CONNECTION, "keep-alive")
                .header("X-Accel-Buffering", "no")
                .body(stream);
    }

    static String sseErrorFrame(ObjectMapper objectMapper, String message, int status) {
        Map<String, Object> error = new LinkedHashMap<>();
        error.put("message", message);
        error.put("status", status);
        try {
            return "data: " + objectMapper.writeValueAsString(Map.of("error", error)) + "\n\n";
        } catch (Exception e) {
            return "data: {\"error\":{\"message\":\"平台代理请求失败\",\"status\":502}}\n\n";
        }
    }

    /**
     * 主动推送 SSE 透传（平台 GET /api/v1/agent/push/stream）：在线消费本租户+应用的运行终态推送。
     */
    @GetMapping(value = "/push/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public ResponseEntity<StreamingResponseBody> pushStream() {
        AuthContext.AuthUser user = AuthContext.get();
        if (user == null) {
            return ResponseEntity.status(HttpServletResponse.SC_UNAUTHORIZED).build();
        }
        return proxySseGet("/api/v1/agent/push/stream", user);
    }

    static String buildPushStreamPath() {
        return "/api/v1/platform/push/stream";
    }

    private ResponseEntity<StreamingResponseBody> proxySseGet(String platformPath, AuthContext.AuthUser user) {
        StreamingResponseBody stream = out -> {
            try {
                HttpURLConnection conn = (HttpURLConnection) URI.create(
                        props.getBaseUrl().replaceAll("/$", "") + platformPath).toURL().openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(props.getConnectTimeoutMs());
                conn.setReadTimeout(Math.max(props.getReadTimeoutMs(), 120000));
                conn.setRequestProperty("Accept", "text/event-stream");
                conn.setRequestProperty("Authorization", "Bearer " + props.getApiKey());
                conn.setRequestProperty("X-User-Token", signUserJwt(user));
                conn.setRequestProperty("X-User-Id", String.valueOf(user.id()));
                conn.setRequestProperty("X-Tenant-Id", props.getTenantId());
                conn.setRequestProperty("X-App-Id", props.getAppId());
                int status = conn.getResponseCode();
                if (status >= 400) {
                    conn.disconnect();
                    log.warn("平台推送代理返回错误：status={}", status);
                    return;
                }
                try (BufferedReader reader = new BufferedReader(
                        new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = reader.readLine()) != null) {
                        out.write((line + "\n").getBytes(StandardCharsets.UTF_8));
                        if (line.isEmpty()) {
                            out.flush();
                        }
                    }
                    out.flush();
                } finally {
                    conn.disconnect();
                }
            } catch (Exception e) {
                log.warn("平台推送SSE代理断开：{}", e.toString());
            }
        };
        return ResponseEntity.ok()
                .contentType(MediaType.TEXT_EVENT_STREAM)
                .cacheControl(CacheControl.noCache())
                .header(HttpHeaders.CONNECTION, "keep-alive")
                .header("X-Accel-Buffering", "no")
                .body(stream);
    }

    /**
     * 运行反馈透传（平台 /api/v1/agent/runs/{runId}/feedback）：点赞/点踩写入平台 ag_run_feedback。
     */
    @PostMapping("/runs/{runId}/feedback")
    public ResponseEntity<String> runFeedback(@PathVariable String runId,
                                              @RequestBody(required = false) Map<String, Object> body) {
        AuthContext.AuthUser user = AuthContext.get();
        if (user == null) {
            return ResponseEntity.status(HttpServletResponse.SC_UNAUTHORIZED).build();
        }
        return forwardJson("POST", buildFeedbackPath(runId), body == null ? Map.of() : body, user);
    }

    static String buildFeedbackPath(String runId) {
        return "/api/v1/agent/runs/" + URLEncoder.encode(runId, StandardCharsets.UTF_8) + "/feedback";
    }

    /**
     * 写工具运行中审批决策透传（平台 POST /api/v1/agent/approvals/{id}/decide?approve=...）：
     * 聊天流收到 approval.required 后由管理员在确认卡片中通过/拒绝。
     */
    @PostMapping("/approvals/{approvalId}/decide")
    public ResponseEntity<String> decideApproval(@PathVariable String approvalId,
                                                 @RequestParam boolean approve,
                                                 @RequestParam(required = false) String note) {
        AuthContext.AuthUser user = AuthContext.get();
        if (user == null) {
            return ResponseEntity.status(HttpServletResponse.SC_UNAUTHORIZED).build();
        }
        return forwardJson("POST", buildApprovalDecidePath(approvalId, approve, note), null, user);
    }

    static String buildApprovalDecidePath(String approvalId, boolean approve, String note) {
        String path = "/api/v1/agent/approvals/" + URLEncoder.encode(approvalId == null ? "" : approvalId, StandardCharsets.UTF_8)
                + "/decide?approve=" + approve;
        if (note != null && !note.isBlank()) {
            path += "&note=" + URLEncoder.encode(note.trim(), StandardCharsets.UTF_8);
        }
        return path;
    }

    /**
     * 平台结构化任务 JSON 透传（平台 /api/v1/agent/tasks），同步返回平台 JSON 或错误响应。
     */
    @PostMapping(value = "/tasks", produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<String> tasks(@RequestBody Map<String, Object> body) {
        AuthContext.AuthUser user = AuthContext.get();
        if (user == null) {
            return ResponseEntity.status(HttpServletResponse.SC_UNAUTHORIZED).build();
        }
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) URI.create(platformTasksUrl(props.getBaseUrl())).toURL().openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(props.getConnectTimeoutMs());
            conn.setReadTimeout(tasksReadTimeoutMs(props));
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("Authorization", "Bearer " + props.getApiKey());
            conn.setRequestProperty("X-User-Token", signUserJwt(user));
            conn.setRequestProperty("X-User-Id", String.valueOf(user.id()));
            conn.setRequestProperty("X-Tenant-Id", props.getTenantId());
            conn.setRequestProperty("X-App-Id", props.getAppId());
            try (var os = conn.getOutputStream()) {
                os.write(objectMapper.writeValueAsBytes(body));
            }
            int status = conn.getResponseCode();
            InputStream in = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
            String respText = in == null ? "" : new String(in.readAllBytes(), StandardCharsets.UTF_8);
            return ResponseEntity.status(status).contentType(MediaType.APPLICATION_JSON).body(respText);
        } catch (Exception e) {
            log.warn("平台任务透传失败：error={}", e.toString());
            return ResponseEntity.status(502).contentType(MediaType.APPLICATION_JSON)
                    .body("{\"status\":502,\"message\":\"通用Agent平台不可用\"}");
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    static String platformTasksUrl(String baseUrl) {
        String base = baseUrl == null ? "" : baseUrl.replaceAll("/$", "");
        return base + "/api/v1/agent/tasks";
    }

    static int tasksReadTimeoutMs(AgentPlatformProperties props) {
        return Math.max(props.getConnectTimeoutMs() * 60, 180000);
    }

    /**
     * 历史会话列表透传（平台 /api/v1/agent/sessions）。
     */
    @GetMapping("/sessions")
    public ResponseEntity<String> sessions(@RequestParam(required = false) String userId,
                                           @RequestParam(required = false) String bizKey,
                                           @RequestParam(defaultValue = "50") int limit) {
        AuthContext.AuthUser user = AuthContext.get();
        if (user == null) {
            return ResponseEntity.status(HttpServletResponse.SC_UNAUTHORIZED).build();
        }
        String query = buildSessionsQuery(userId, bizKey, limit);
        return forwardGet("/api/v1/agent/sessions" + query, user);
    }

    /**
     * 会话消息历史透传（平台 /api/v1/agent/sessions/{sessionId}/messages）。
     */
    @GetMapping("/sessions/{sessionId}/messages")
    public ResponseEntity<String> sessionMessages(@PathVariable String sessionId,
                                                  @RequestParam(defaultValue = "100") int limit,
                                                  @RequestParam(required = false) String bizKey) {
        AuthContext.AuthUser user = AuthContext.get();
        if (user == null) {
            return ResponseEntity.status(HttpServletResponse.SC_UNAUTHORIZED).build();
        }
        String query = buildSessionMessagesQuery(bizKey, limit);
        return forwardGet("/api/v1/agent/sessions/" + sessionId + "/messages" + query, user);
    }

    /**
     * 清空某业务维度（项目）下的平台历史会话（删除项目或用户点“清空历史”时调用）。
     */
    @DeleteMapping("/sessions")
    public ResponseEntity<String> deleteSessions(@RequestParam(required = false) String bizKey) {
        AuthContext.AuthUser user = AuthContext.get();
        if (user == null) {
            return ResponseEntity.status(HttpServletResponse.SC_UNAUTHORIZED).build();
        }
        if (bizKey == null || bizKey.isBlank()) {
            return ResponseEntity.badRequest().contentType(MediaType.APPLICATION_JSON)
                    .body("{\"code\":1001,\"message\":\"bizKey不能为空\"}");
        }
        return forwardDelete("/api/v1/agent/sessions" + buildDeleteSessionsQuery(bizKey.trim()), user);
    }

    static String buildDeleteSessionsQuery(String bizKey) {
        return "?bizKey=" + URLEncoder.encode(bizKey, StandardCharsets.UTF_8);
    }

    static String buildSessionsQuery(String userId, String bizKey, int limit) {
        return "?limit=" + Math.max(1, Math.min(limit, 200))
                + (userId == null || userId.isBlank() ? "" : "&userId=" + URLEncoder.encode(userId, StandardCharsets.UTF_8))
                + (bizKey == null || bizKey.isBlank() ? "" : "&bizKey=" + URLEncoder.encode(bizKey, StandardCharsets.UTF_8));
    }

    static String buildSessionMessagesQuery(String bizKey, int limit) {
        return "?limit=" + Math.max(1, Math.min(limit, 500))
                + (bizKey == null || bizKey.isBlank() ? "" : "&bizKey=" + URLEncoder.encode(bizKey, StandardCharsets.UTF_8));
    }

    /**
     * 提取平台返回的错误 message 透传给前端（如会话 bizKey 冲突文案），非 JSON 时给默认提示。
     */
    static String extractErrorMessage(String errBody, int status, ObjectMapper objectMapper) {
        String fallback = "通用Agent平台不可用（" + status + "）";
        if (errBody == null || errBody.isBlank()) {
            return fallback;
        }
        try {
            String platformMsg = objectMapper.readTree(errBody).path("message").asText("");
            return platformMsg.isBlank() ? fallback : platformMsg;
        } catch (Exception e) {
            return fallback;
        }
    }

    /**
     * 会话附件上传透传（平台 /api/v1/agent/sessions/{sessionId}/attachments）：支持 PDF/Word/PPT/Excel/文本与图片 OCR。
     */
    @PostMapping(value = "/sessions/{sessionId}/attachments", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<String> uploadAttachment(@PathVariable String sessionId,
                                                   @RequestParam("file") MultipartFile file) {
        AuthContext.AuthUser user = AuthContext.get();
        if (user == null) {
            return ResponseEntity.status(HttpServletResponse.SC_UNAUTHORIZED).contentType(MediaType.APPLICATION_JSON)
                    .body("{\"status\":401,\"message\":\"未登录\"}");
        }
        return forwardMultipart(buildAttachmentPath(sessionId), file, user);
    }

    /**
     * 会话附件列表透传（平台 GET /api/v1/agent/sessions/{sessionId}/attachments）。
     */
    @GetMapping("/sessions/{sessionId}/attachments")
    public ResponseEntity<String> listAttachments(@PathVariable String sessionId) {
        AuthContext.AuthUser user = AuthContext.get();
        if (user == null) {
            return ResponseEntity.status(HttpServletResponse.SC_UNAUTHORIZED).build();
        }
        return forwardJson("GET", buildAttachmentPath(sessionId), null, user);
    }

    /**
     * 会话附件删除透传（平台 DELETE /api/v1/agent/sessions/{sessionId}/attachments/{attachmentId}）。
     */
    @DeleteMapping("/sessions/{sessionId}/attachments/{attachmentId}")
    public ResponseEntity<String> deleteAttachment(@PathVariable String sessionId,
                                                   @PathVariable String attachmentId) {
        AuthContext.AuthUser user = AuthContext.get();
        if (user == null) {
            return ResponseEntity.status(HttpServletResponse.SC_UNAUTHORIZED).build();
        }
        return forwardJson("DELETE", buildAttachmentPath(sessionId) + "/"
                + URLEncoder.encode(attachmentId, StandardCharsets.UTF_8), null, user);
    }

    static String buildAttachmentPath(String sessionId) {
        return "/api/v1/agent/sessions/" + URLEncoder.encode(sessionId, StandardCharsets.UTF_8) + "/attachments";
    }

    private ResponseEntity<String> forwardMultipart(String platformPath, MultipartFile file, AuthContext.AuthUser user) {
        HttpURLConnection conn = null;
        try {
            if (file == null || file.isEmpty()) {
                return ResponseEntity.badRequest().contentType(MediaType.APPLICATION_JSON)
                        .body("{\"status\":400,\"message\":\"附件内容为空\"}");
            }
            String boundary = "----TraceAgentBoundary" + System.nanoTime();
            String filename = sanitizeFilename(file.getOriginalFilename());
            String contentType = file.getContentType() == null ? "application/octet-stream" : file.getContentType();
            byte[] bytes = file.getBytes();
            String header = "--" + boundary + "\r\n"
                    + "Content-Disposition: form-data; name=\"file\"; filename=\"" + filename + "\"\r\n"
                    + "Content-Type: " + contentType + "\r\n\r\n";
            String footer = "\r\n--" + boundary + "--\r\n";
            ByteArrayOutputStream body = new ByteArrayOutputStream();
            body.write(header.getBytes(StandardCharsets.UTF_8));
            body.write(bytes);
            body.write(footer.getBytes(StandardCharsets.UTF_8));
            conn = (HttpURLConnection) URI.create(
                    props.getBaseUrl().replaceAll("/$", "") + platformPath).toURL().openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(props.getConnectTimeoutMs());
            conn.setReadTimeout(Math.max(props.getReadTimeoutMs(), 60000));
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("Authorization", "Bearer " + props.getApiKey());
            conn.setRequestProperty("X-User-Token", signUserJwt(user));
            conn.setRequestProperty("X-User-Id", String.valueOf(user.id()));
            conn.setRequestProperty("X-Tenant-Id", props.getTenantId());
            conn.setRequestProperty("X-App-Id", props.getAppId());
            try (var os = conn.getOutputStream()) {
                os.write(body.toByteArray());
            }
            int status = conn.getResponseCode();
            InputStream in = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
            String respText = in == null ? "" : new String(in.readAllBytes(), StandardCharsets.UTF_8);
            return ResponseEntity.status(status).contentType(MediaType.APPLICATION_JSON).body(respText);
        } catch (Exception e) {
            log.warn("平台附件透传失败：path={} error={}", platformPath, e.toString());
            return ResponseEntity.status(502).contentType(MediaType.APPLICATION_JSON)
                    .body("{\"status\":502,\"message\":\"通用Agent平台不可用\"}");
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private static String sanitizeFilename(String name) {
        String n = name == null || name.isBlank() ? "unnamed" : name;
        n = n.replace("\\", "_").replace("/", "_").replace("\"", "_").replace("\r", "").replace("\n", "");
        return n.length() > 120 ? n.substring(n.length() - 120) : n;
    }

    private ResponseEntity<String> forwardGet(String path, AuthContext.AuthUser user) {
        return forwardJson("GET", path, user);
    }

    private ResponseEntity<String> forwardDelete(String path, AuthContext.AuthUser user) {
        return forwardJson("DELETE", path, user);
    }

    private ResponseEntity<String> forwardJson(String method, String path, AuthContext.AuthUser user) {
        return forwardJson(method, path, null, user);
    }

    private ResponseEntity<String> forwardJson(String method, String path, Object requestBody, AuthContext.AuthUser user) {
        try {
            HttpURLConnection conn = (HttpURLConnection) URI.create(
                    props.getBaseUrl().replaceAll("/$", "") + path).toURL().openConnection();
            conn.setRequestMethod(method);
            conn.setConnectTimeout(props.getConnectTimeoutMs());
            conn.setReadTimeout(props.getConnectTimeoutMs());
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("Authorization", "Bearer " + props.getApiKey());
            conn.setRequestProperty("X-User-Token", signUserJwt(user));
            conn.setRequestProperty("X-User-Id", String.valueOf(user.id()));
            conn.setRequestProperty("X-Tenant-Id", props.getTenantId());
            conn.setRequestProperty("X-App-Id", props.getAppId());
            if (requestBody != null) {
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json");
                try (var os = conn.getOutputStream()) {
                    os.write(objectMapper.writeValueAsBytes(requestBody));
                }
            }
            int status = conn.getResponseCode();
            var in = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
            String body = in == null ? "" : new String(in.readAllBytes(), StandardCharsets.UTF_8);
            conn.disconnect();
            return ResponseEntity.status(status).contentType(MediaType.APPLICATION_JSON).body(body);
        } catch (Exception e) {
            log.warn("平台透传失败：method={} path={} error={}", method, path, e.toString());
            return ResponseEntity.status(502).contentType(MediaType.APPLICATION_JSON)
                    .body("{\"status\":502,\"message\":\"通用Agent平台不可用\"}");
        }
    }

    private String signUserJwt(AuthContext.AuthUser user) {
        return PlatformJwtSupport.signUserJwt(props, objectMapper, user);
    }
}
