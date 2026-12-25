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
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URI;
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
        StreamingResponseBody stream = out -> {
            HttpURLConnection conn = (HttpURLConnection) URI.create(
                    props.getBaseUrl().replaceAll("/$", "") + "/api/v1/agent/runs").toURL().openConnection();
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
            Map<String, Object> payload = new LinkedHashMap<>(body);
            payload.putIfAbsent("agentId", props.getAgentId());
            payload.putIfAbsent("stream", true);
            try (var os = conn.getOutputStream()) {
                os.write(objectMapper.writeValueAsBytes(payload));
            }
            int status = conn.getResponseCode();
            if (status >= 400) {
                String err = new String(conn.getErrorStream().readAllBytes(), StandardCharsets.UTF_8);
                log.warn("平台代理返回错误：status={} body={}", status, err);
                out.write(("data: " + objectMapper.writeValueAsString(
                        Map.of("error", Map.of("message", "通用Agent平台不可用（" + status + "）", "status", status)))
                        + "\n\n").getBytes(StandardCharsets.UTF_8));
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
        };
        return ResponseEntity.ok()
                .contentType(MediaType.TEXT_EVENT_STREAM)
                .cacheControl(CacheControl.noCache())
                .header(HttpHeaders.CONNECTION, "keep-alive")
                .header("X-Accel-Buffering", "no")
                .body(stream);
    }

    /**
     * 历史会话列表透传（平台 /api/v1/agent/sessions）。
     */
    @GetMapping("/sessions")
    public ResponseEntity<String> sessions(@RequestParam(required = false) String userId,
                                           @RequestParam(defaultValue = "50") int limit) {
        AuthContext.AuthUser user = AuthContext.get();
        if (user == null) {
            return ResponseEntity.status(HttpServletResponse.SC_UNAUTHORIZED).build();
        }
        String query = "?limit=" + Math.max(1, Math.min(limit, 200))
                + (userId == null || userId.isBlank() ? "" : "&userId=" + userId);
        return forwardGet("/api/v1/agent/sessions" + query, user);
    }

    /**
     * 会话消息历史透传（平台 /api/v1/agent/sessions/{sessionId}/messages）。
     */
    @GetMapping("/sessions/{sessionId}/messages")
    public ResponseEntity<String> sessionMessages(@PathVariable String sessionId,
                                                  @RequestParam(defaultValue = "100") int limit) {
        AuthContext.AuthUser user = AuthContext.get();
        if (user == null) {
            return ResponseEntity.status(HttpServletResponse.SC_UNAUTHORIZED).build();
        }
        return forwardGet("/api/v1/agent/sessions/" + sessionId + "/messages?limit="
                + Math.max(1, Math.min(limit, 500)), user);
    }

    private ResponseEntity<String> forwardGet(String path, AuthContext.AuthUser user) {
        try {
            HttpURLConnection conn = (HttpURLConnection) URI.create(
                    props.getBaseUrl().replaceAll("/$", "") + path).toURL().openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(props.getConnectTimeoutMs());
            conn.setReadTimeout(props.getConnectTimeoutMs());
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("Authorization", "Bearer " + props.getApiKey());
            conn.setRequestProperty("X-User-Token", signUserJwt(user));
            conn.setRequestProperty("X-User-Id", String.valueOf(user.id()));
            conn.setRequestProperty("X-Tenant-Id", props.getTenantId());
            conn.setRequestProperty("X-App-Id", props.getAppId());
            int status = conn.getResponseCode();
            var in = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
            String body = in == null ? "" : new String(in.readAllBytes(), StandardCharsets.UTF_8);
            conn.disconnect();
            return ResponseEntity.status(status).contentType(MediaType.APPLICATION_JSON).body(body);
        } catch (Exception e) {
            log.warn("平台会话透传失败：path={} error={}", path, e.toString());
            return ResponseEntity.status(502).contentType(MediaType.APPLICATION_JSON)
                    .body("{\"status\":502,\"message\":\"通用Agent平台不可用\"}");
        }
    }

    private String signUserJwt(AuthContext.AuthUser user) {
        try {
            Base64.Encoder enc = Base64.getUrlEncoder().withoutPadding();
            String header = enc.encodeToString(objectMapper.writeValueAsBytes(
                    Map.of("alg", "HS256", "typ", "JWT")));
            Map<String, Object> claims = new LinkedHashMap<>();
            claims.put("sub", String.valueOf(user.id()));
            claims.put("tenantId", props.getTenantId());
            claims.put("aud", "agent-platform");
            claims.put("exp", Instant.now().getEpochSecond() + 3600);
            claims.put("roles", List.of(user.role() == null ? "user" : user.role()));
            claims.put("scopes", List.of());
            String body = enc.encodeToString(objectMapper.writeValueAsBytes(claims));
            String unsigned = header + "." + body;
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(props.getUserJwtSecret().getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return unsigned + "." + enc.encodeToString(mac.doFinal(unsigned.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException("签发通用Agent平台用户JWT失败", e);
        }
    }
}
