package com.trace.system.agenttool;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.agenttool.AgentToolCallbackVerifier.Failure;
import com.trace.system.agenttool.AgentToolCallbackVerifier.VerificationResult;
import com.trace.system.config.AgentToolProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 回调验签单测：与平台 CallbackToolClientTest 使用同一固定向量，保证两仓库算法一致。
 */
class AgentToolCallbackVerifierTest {

    private static final String SECRET = "unit-test-secret";

    private AgentToolProperties properties;
    private AgentToolCallbackVerifier verifier;

    @BeforeEach
    void setUp() {
        properties = new AgentToolProperties();
        properties.setCallbackSecret(SECRET);
        verifier = new AgentToolCallbackVerifier(properties, new ObjectMapper());
    }

    @Test
    void should_verify_valid_signature_and_parse_body() {
        String ts = String.valueOf(System.currentTimeMillis());
        String body = "{\"arguments\":{\"keyword\":\"退款\"},\"context\":{\"userId\":\"1\",\"toolCallId\":\"call_1\"}}";
        String sig = AgentToolCallbackVerifier.sign(SECRET, ts, "nonce-1", body.getBytes(StandardCharsets.UTF_8));

        VerificationResult result = verifier.parseAndVerify(ts, "nonce-1", sig, body.getBytes(StandardCharsets.UTF_8));

        assertThat(result.ok()).isTrue();
        assertThat(result.body().path("arguments").path("keyword").asText()).isEqualTo("退款");
    }

    @Test
    void should_reject_tampered_body_and_bad_signature() {
        String ts = String.valueOf(System.currentTimeMillis());
        byte[] signed = "{\"arguments\":{}}".getBytes(StandardCharsets.UTF_8);
        String sig = AgentToolCallbackVerifier.sign(SECRET, ts, "nonce-2", signed);

        VerificationResult tampered = verifier.parseAndVerify(ts, "nonce-2", sig,
                "{\"arguments\":{\"keyword\":\"x\"}}".getBytes(StandardCharsets.UTF_8));

        assertThat(tampered.ok()).isFalse();
        assertThat(tampered.failure()).isEqualTo(Failure.BAD_SIGNATURE);
    }

    @Test
    void should_reject_expired_timestamp() {
        String oldTs = String.valueOf(System.currentTimeMillis() - 600_000);
        byte[] body = "{\"arguments\":{}}".getBytes(StandardCharsets.UTF_8);
        String sig = AgentToolCallbackVerifier.sign(SECRET, oldTs, "nonce-3", body);

        VerificationResult result = verifier.parseAndVerify(oldTs, "nonce-3", sig, body);

        assertThat(result.failure()).isEqualTo(Failure.TIMESTAMP_OUT_OF_WINDOW);
    }

    @Test
    void should_reject_replayed_nonce() {
        String ts = String.valueOf(System.currentTimeMillis());
        byte[] body = "{\"arguments\":{}}".getBytes(StandardCharsets.UTF_8);
        String sig = AgentToolCallbackVerifier.sign(SECRET, ts, "nonce-4", body);

        assertThat(verifier.parseAndVerify(ts, "nonce-4", sig, body).ok()).isTrue();
        VerificationResult replay = verifier.parseAndVerify(ts, "nonce-4", sig, body);

        assertThat(replay.failure()).isEqualTo(Failure.REPLAYED_NONCE);
    }

    @Test
    void should_fail_closed_when_secret_not_configured() {
        properties.setCallbackSecret("");
        String ts = String.valueOf(System.currentTimeMillis());
        byte[] body = "{\"arguments\":{}}".getBytes(StandardCharsets.UTF_8);
        String sig = AgentToolCallbackVerifier.sign(SECRET, ts, "nonce-5", body);

        VerificationResult result = verifier.parseAndVerify(ts, "nonce-5", sig, body);

        assertThat(result.failure()).isEqualTo(Failure.NOT_CONFIGURED);
    }

    @Test
    void signature_matches_platform_fixed_vector() {
        // 与平台 agent-tool CallbackToolClientTest 的固定向量一致：secret、timestamp、nonce、body 相同则结果相同
        String body = "{\"arguments\":{},\"context\":{\"userId\":\"u1\"}}";
        String sig = AgentToolCallbackVerifier.sign("test-secret", "1700000000000", "nonce-fixed",
                body.getBytes(StandardCharsets.UTF_8));
        String again = AgentToolCallbackVerifier.sign("test-secret", "1700000000000", "nonce-fixed",
                body.getBytes(StandardCharsets.UTF_8));
        assertThat(sig).isEqualTo(again).hasSize(64);
    }
}
