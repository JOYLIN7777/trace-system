package com.trace.system.security;

import org.junit.jupiter.api.Test;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.util.HexFormat;

import static org.junit.jupiter.api.Assertions.*;

/** 上线规格：内部检索服务签名验签——合法通过、伪造拒绝、过期拒绝。 */
class InternalServiceSignerTest {

    private static final String SECRET = "test-internal-secret";
    private final InternalServiceSigner signer = new InternalServiceSigner(SECRET, 300000L);

    private static String sign(String serviceId, String timestamp, String nonce,
                               String userId, String tenantId, String roles, String body) throws Exception {
        String payload = serviceId + "\n" + timestamp + "\n" + nonce + "\n"
                + userId + "\n" + tenantId + "\n" + roles + "\n" + body;
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(SECRET.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        return HexFormat.of().formatHex(mac.doFinal(payload.getBytes(StandardCharsets.UTF_8)));
    }

    @Test
    void should_accept_valid_signature() throws Exception {
        String ts = String.valueOf(System.currentTimeMillis());
        String body = "{\"query\":\"测试\",\"topK\":5}";
        String sign = sign("agent-platform", ts, "n1", "u1", "t1", "admin", body);
        assertTrue(signer.verify("agent-platform", ts, "n1", "u1", "t1", "admin", body, sign));
    }

    @Test
    void should_reject_tampered_body_or_signature() throws Exception {
        String ts = String.valueOf(System.currentTimeMillis());
        String body = "{\"query\":\"测试\",\"topK\":5}";
        String sign = sign("agent-platform", ts, "n1", "u1", "t1", "admin", body);
        assertFalse(signer.verify("agent-platform", ts, "n1", "u1", "t1", "admin", body + " ", sign));
        assertFalse(signer.verify("agent-platform", ts, "n1", "u1", "t1", "admin", body, "deadbeef"));
    }

    @Test
    void should_reject_expired_timestamp() throws Exception {
        String ts = String.valueOf(System.currentTimeMillis() - 600_000L);
        String body = "{\"query\":\"测试\"}";
        String sign = sign("agent-platform", ts, "n1", "u1", "t1", "admin", body);
        assertFalse(signer.verify("agent-platform", ts, "n1", "u1", "t1", "admin", body, sign));
    }

    @Test
    void should_fail_closed_when_secret_missing() {
        InternalServiceSigner noSecret = new InternalServiceSigner("", 300000L);
        assertFalse(noSecret.verify("s", "1", "n", "", "", "", "{}", "abc"));
    }
}
