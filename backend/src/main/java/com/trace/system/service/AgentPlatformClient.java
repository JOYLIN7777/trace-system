package com.trace.system.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.config.AgentPlatformProperties;
import com.trace.system.dto.agent.AgentChatStreamReq;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * 通用Agent平台后端代理客户端（上线规格）：
 * trace-system 作为业务系统接入平台，前端零改动（仍消费 OpenAI 格式 SSE）。
 *
 * <p>职责：①签发业务用户JWT（HS256，密钥与平台 ag_app.user_jwt_secret 一致）；
 * ②转发对话到平台 POST /api/v1/agent/runs（SSE）；
 * ③把平台事件协议（message.delta/reasoning.delta/citation/usage/run.completed）
 * 转成前端熟悉的 OpenAI 格式（choices[0].delta.content / reasoning_content / usage / [DONE]）。</p>
 *
 * @author 追溯系统研发组
 */
@Component
public class AgentPlatformClient {

    private static final Logger log = LoggerFactory.getLogger(AgentPlatformClient.class);

    private final AgentPlatformProperties props;
    private final ObjectMapper objectMapper;

    public AgentPlatformClient(AgentPlatformProperties props, ObjectMapper objectMapper) {
        this.props = props;
        this.objectMapper = objectMapper;
    }

    /** 代理一次流式对话，输出 OpenAI 格式 SSE 到 out。 */
    public void proxyStream(AgentChatStreamReq req, OutputStream out, Long userId, String role) throws java.io.IOException {
        String input = extractUserInput(req);
        if (input == null || input.isBlank()) {
            writeOpenAi(out, Map.of("error", Map.of("message", "对话内容不能为空", "status", 400)));
            writeDone(out);
            return;
        }

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("input", input);
        body.put("stream", true);
        // 会话/历史切到平台：稳定 sessionId 让多轮历史在平台 ag_run 中沉淀
        body.put("sessionId", deriveSessionId(req, userId));
        List<Map<String, Object>> images = extractImages(req);
        if (!images.isEmpty()) {
            body.put("images", images);
        }
        if (props.getAgentId() != null && !props.getAgentId().isBlank()) {
            body.put("agentId", props.getAgentId());
        }
        if (req.getProjectCode() != null && !req.getProjectCode().isBlank()) {
            body.put("context", Map.of("projectCode", req.getProjectCode()));
        }
        body.put("clientRequestId", UUID.randomUUID().toString());

        String userJwt = signUserJwt(userId == null ? "anonymous" : String.valueOf(userId), role);
        HttpURLConnection conn = (HttpURLConnection) URI.create(props.getBaseUrl().replaceAll("/$", "")
                + "/api/v1/agent/runs").toURL().openConnection();
        conn.setRequestMethod("POST");
        conn.setConnectTimeout(props.getConnectTimeoutMs());
        conn.setReadTimeout(props.getReadTimeoutMs());
        conn.setDoOutput(true);
        conn.setRequestProperty("Content-Type", "application/json");
        conn.setRequestProperty("Accept", "text/event-stream");
        conn.setRequestProperty("Authorization", "Bearer " + props.getApiKey());
        conn.setRequestProperty("X-User-Token", userJwt);
        conn.setRequestProperty("X-Tenant-Id", props.getTenantId());
        conn.setRequestProperty("X-App-Id", props.getAppId());

        try (OutputStream os = conn.getOutputStream()) {
            os.write(objectMapper.writeValueAsBytes(body));
        }

        int status = conn.getResponseCode();
        if (status >= 400) {
            String err = readAll(conn.getErrorStream());
            log.warn("通用Agent平台返回错误：status={} body={}", status, err);
            writeOpenAi(out, Map.of("error", Map.of("message", "通用Agent平台不可用（" + status + "）", "status", status)));
            writeDone(out);
            return;
        }

        // 逐行读取平台 SSE，转换为 OpenAI 格式写出
        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                if (!line.startsWith("data:")) continue;
                String payload = line.substring(5).trim();
                if (payload.isEmpty() || "[DONE]".equals(payload)) continue;
                JsonNode evt;
                try { evt = objectMapper.readTree(payload); } catch (Exception e) { continue; }
                convertAndWrite(evt, out);
            }
        } finally {
            conn.disconnect();
        }
        writeDone(out);
    }

    /** 平台事件 → OpenAI 格式 SSE。 */
    private void convertAndWrite(JsonNode evt, OutputStream out) throws java.io.IOException {
        String type = evt.path("type").asText("");
        JsonNode data = evt.path("data");
        switch (type) {
            case "run.started" -> {
                String runId = data.path("runId").asText("");
                if (!runId.isEmpty()) {
                    writeOpenAi(out, Map.of("run_id", runId));
                }
            }
            case "tool.started" -> {
                // 客户端工具：把 clientInvoke + 完整参数透传给前端执行器
                Map<String, Object> delta = new LinkedHashMap<>();
                delta.put("tool_call_id", data.path("toolCallId").asText(""));
                delta.put("tool_name", data.path("toolName").asText(""));
                delta.put("args_summary", data.path("argsSummary").asText(""));
                delta.put("arguments", data.path("arguments").asText(""));
                delta.put("client_invoke", data.path("clientInvoke").asBoolean(false));
                writeOpenAi(out, Map.of("tool_started", delta));
            }
            case "message.delta" -> {
                String delta = data.path("delta").asText("");
                if (!delta.isEmpty()) {
                    writeOpenAi(out, Map.of("choices", List.of(Map.of("delta", Map.of("content", delta)))));
                }
            }
            case "reasoning.delta" -> {
                String delta = data.path("delta").asText("");
                if (!delta.isEmpty()) {
                    writeOpenAi(out, Map.of("choices", List.of(Map.of("delta", Map.of("reasoning_content", delta)))));
                }
            }
            case "citation" -> {
                // 引用角标作为正文片段透传（前端按[cN]展示）
                String citationId = data.path("citationId").asText("");
                String title = data.path("title").asText("");
                if (!citationId.isEmpty()) {
                    String suffix = " [" + citationId + (title.isEmpty() ? "" : " " + title) + "]";
                    writeOpenAi(out, Map.of("choices", List.of(Map.of("delta", Map.of("content", suffix)))));
                }
            }
            case "usage" -> {
                int pt = data.path("inputTokens").asInt(0);
                int ct = data.path("outputTokens").asInt(0);
                writeOpenAi(out, Map.of("usage", Map.of(
                        "prompt_tokens", pt, "completion_tokens", ct, "total_tokens", pt + ct)));
            }
            case "client.action" -> {
                // 平台 client.action（如 open_page）转成前端可识别的 agent_action chunk
                JsonNode action = data.path("action");
                if (!action.isMissingNode() && !action.isNull()) {
                    writeOpenAi(out, Map.of("agent_action", Map.of(
                            "type", action.path("type").asText(""),
                            "target", action.path("target").asText(""))));
                }
            }
            case "run.failed" -> {
                String msg = data.path("message").asText("通用Agent平台运行失败");
                writeOpenAi(out, Map.of("error", Map.of("message", msg)));
            }
            default -> { /* run.started / tool.* / ping / run.completed 忽略 */ }
        }
    }

    private void writeOpenAi(OutputStream out, Map<String, Object> chunk) throws java.io.IOException {
        out.write(("data: " + objectMapper.writeValueAsString(chunk) + "\n\n").getBytes(StandardCharsets.UTF_8));
        out.flush();
    }

    private void writeDone(OutputStream out) throws java.io.IOException {
        out.write("data: [DONE]\n\n".getBytes(StandardCharsets.UTF_8));
        out.flush();
    }

    private String extractUserInput(AgentChatStreamReq req) {
        if (req == null || req.getMessages() == null || req.getMessages().isEmpty()) return null;
        for (int i = req.getMessages().size() - 1; i >= 0; i--) {
            Object m = req.getMessages().get(i);
            if (m instanceof Map<?, ?> map && "user".equals(String.valueOf(map.get("role")))) {
                Object content = map.get("content");
                if (content instanceof String s) return s;
                if (content instanceof List<?> parts) {
                    StringBuilder sb = new StringBuilder();
                    for (Object p : parts) {
                        if (p instanceof Map<?, ?> pm && "text".equals(String.valueOf(pm.get("type")))) {
                            sb.append(String.valueOf(pm.get("text")));
                        }
                    }
                    return sb.toString();
                }
            }
        }
        return null;
    }

    /** 按项目+用户派生稳定会话ID，使平台会话与历史可持续累积。 */
    private static String deriveSessionId(AgentChatStreamReq req, Long userId) {
        String project = req.getProjectCode() == null ? "default" : req.getProjectCode();
        String uid = userId == null ? "anonymous" : String.valueOf(userId);
        return "ses_trace_" + Integer.toHexString((project + ":" + uid).hashCode());
    }

    /** 从最后一条 user 消息提取图片（OpenAI image_url 格式 → 平台 ImageInput 格式）。 */
    private static List<Map<String, Object>> extractImages(AgentChatStreamReq req) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (req == null || req.getMessages() == null) return out;
        for (int i = req.getMessages().size() - 1; i >= 0; i--) {
            Object m = req.getMessages().get(i);
            if (m instanceof Map<?, ?> map && "user".equals(String.valueOf(map.get("role")))
                    && map.get("content") instanceof List<?> parts) {
                for (Object p : parts) {
                    if (p instanceof Map<?, ?> pm && "image_url".equals(String.valueOf(pm.get("type")))) {
                        Object urlObj = pm.get("image_url");
                        String url = urlObj instanceof Map<?, ?> um ? String.valueOf(um.get("url")) : String.valueOf(urlObj);
                        if (url == null || url.isBlank()) continue;
                        Map<String, Object> img = new LinkedHashMap<>();
                        if (url.startsWith("data:")) {
                            int comma = url.indexOf(',');
                            String meta = comma > 0 ? url.substring(0, comma) : "";
                            String mime = meta.startsWith("data:") && meta.contains(";") ? meta.substring(5, meta.indexOf(';')) : "image/png";
                            img.put("mediaType", mime);
                            img.put("data", comma > 0 ? url.substring(comma + 1) : url);
                        } else {
                            img.put("url", url);
                        }
                        out.add(img);
                    }
                }
                break;
            }
        }
        return out;
    }

    /** 签发 HS256 用户JWT（aud=agent-platform，含sub/tenantId/roles/scopes/exp）。 */
    public String signUserJwt(String sub, String role) {
        try {
            long exp = Instant.now().getEpochSecond() + 3600;
            Map<String, Object> header = Map.of("alg", "HS256", "typ", "JWT");
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("sub", sub);
            payload.put("tenantId", props.getTenantId());
            payload.put("aud", "agent-platform");
            payload.put("exp", exp);
            payload.put("roles", List.of(role == null ? "user" : role));
            payload.put("scopes", List.of());
            Base64.Encoder enc = Base64.getUrlEncoder().withoutPadding();
            String body = enc.encodeToString(objectMapper.writeValueAsBytes(header))
                    + "." + enc.encodeToString(objectMapper.writeValueAsBytes(payload));
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(props.getUserJwtSecret().getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            String sign = enc.encodeToString(mac.doFinal(body.getBytes(StandardCharsets.UTF_8)));
            return body + "." + sign;
        } catch (Exception e) {
            throw new IllegalStateException("签发通用Agent平台用户JWT失败", e);
        }
    }

    private String readAll(java.io.InputStream in) throws java.io.IOException {
        if (in == null) return "";
        try (BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = r.readLine()) != null) sb.append(line);
            return sb.toString();
        }
    }

    /** 转发客户端工具执行结果到平台 /api/v1/agent/runs/{runId}/tool-result。 */
    public boolean submitToolResult(String runId, String toolCallId, String result, Long userId, String role) throws java.io.IOException {
        String url = props.getBaseUrl().replaceAll("/$", "") + "/api/v1/agent/runs/" + runId + "/tool-result";
        HttpURLConnection conn = (HttpURLConnection) URI.create(url).toURL().openConnection();
        conn.setRequestMethod("POST");
        conn.setConnectTimeout(props.getConnectTimeoutMs());
        conn.setReadTimeout(props.getReadTimeoutMs());
        conn.setDoOutput(true);
        conn.setRequestProperty("Content-Type", "application/json");
        conn.setRequestProperty("Authorization", "Bearer " + props.getApiKey());
        conn.setRequestProperty("X-User-Token", signUserJwt(userId == null ? "anonymous" : String.valueOf(userId), role));
        conn.setRequestProperty("X-Tenant-Id", props.getTenantId());
        conn.setRequestProperty("X-App-Id", props.getAppId());
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("toolCallId", toolCallId);
        body.put("result", result);
        try (OutputStream os = conn.getOutputStream()) {
            os.write(objectMapper.writeValueAsBytes(body));
        }
        int status = conn.getResponseCode();
        String resp = readAll(status >= 400 ? conn.getErrorStream() : conn.getInputStream());
        conn.disconnect();
        if (status >= 400) {
            log.warn("回传客户端工具结果失败：runId={} toolCallId={} status={} body={}", runId, toolCallId, status, resp);
            return false;
        }
        return resp.contains("true");
    }
}
