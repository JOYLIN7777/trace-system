package com.trace.system.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.config.AgentPlatformProperties;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayOutputStream;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/** 上线规格：trace-system 后端代理对接通用Agent平台——JWT签发与SSE事件协议转换。 */
class AgentPlatformClientTest {

    private final ObjectMapper mapper = new ObjectMapper();

    private AgentPlatformClient client() {
        AgentPlatformProperties p = new AgentPlatformProperties();
        p.setUserJwtSecret("shared-hs256-secret");
        p.setTenantId("default");
        p.setAppId("trace-system");
        return new AgentPlatformClient(p, mapper);
    }

    @Test
    void should_sign_hs256_jwt_with_required_claims() throws Exception {
        String jwt = client().signUserJwt("42", "admin");
        String[] parts = jwt.split("\\.");
        assertEquals(3, parts.length);
        String payloadJson = new String(Base64.getUrlDecoder().decode(parts[1]), StandardCharsets.UTF_8);
        Map<?, ?> claims = mapper.readValue(payloadJson, Map.class);
        assertEquals("42", claims.get("sub"));
        assertEquals("default", claims.get("tenantId"));
        assertEquals("agent-platform", claims.get("aud"));
        assertTrue(((Number) claims.get("exp")).longValue() > System.currentTimeMillis() / 1000);
    }

    @Test
    void should_convert_platform_events_to_openai_sse() throws Exception {
        Method m = AgentPlatformClient.class.getDeclaredMethod("convertAndWrite",
                com.fasterxml.jackson.databind.JsonNode.class, java.io.OutputStream.class);
        m.setAccessible(true);
        AgentPlatformClient c = client();

        ByteArrayOutputStream out = new ByteArrayOutputStream();
        m.invoke(c, mapper.readTree("{\"type\":\"message.delta\",\"data\":{\"delta\":\"你好\"}}"), out);
        m.invoke(c, mapper.readTree("{\"type\":\"reasoning.delta\",\"data\":{\"delta\":\"思考\"}}"), out);
        m.invoke(c, mapper.readTree("{\"type\":\"usage\",\"data\":{\"inputTokens\":10,\"outputTokens\":5}}"), out);
        String sse = out.toString(StandardCharsets.UTF_8);
        assertTrue(sse.contains("\"content\":\"你好\""));
        assertTrue(sse.contains("\"reasoning_content\":\"思考\""));
        assertTrue(sse.contains("\"prompt_tokens\":10"));
        assertTrue(sse.contains("\"total_tokens\":15"));
    }

    @Test
    void should_convert_client_action_to_agent_action_chunk() throws Exception {
        Method m = AgentPlatformClient.class.getDeclaredMethod("convertAndWrite",
                com.fasterxml.jackson.databind.JsonNode.class, java.io.OutputStream.class);
        m.setAccessible(true);
        AgentPlatformClient c = client();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        m.invoke(c, mapper.readTree("{\"type\":\"client.action\",\"data\":{\"action\":{\"type\":\"open_page\",\"target\":\"/interfaces\"}}}"), out);
        String sse = out.toString(StandardCharsets.UTF_8);
        assertTrue(sse.contains("\"agent_action\""));
        assertTrue(sse.contains("\"open_page\""));
        assertTrue(sse.contains("\"/interfaces\""));
    }
}
