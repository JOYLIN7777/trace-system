package com.trace.system.platform;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.config.AgentPlatformProperties;
import com.trace.system.security.AuthContext;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 签发透传给通用Agent平台的短时用户 JWT（供代理与知识推送共用同一签名口径）。
 */
public final class PlatformJwtSupport {

    private PlatformJwtSupport() {
    }

    public static String signUserJwt(AgentPlatformProperties props, ObjectMapper objectMapper, AuthContext.AuthUser user) {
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
