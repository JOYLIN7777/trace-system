package com.trace.system.agenttool;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.config.AgentToolProperties;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 校验通用Agent平台回调的签名、时间戳窗口与nonce防重放。
 * <p>
 * 与平台侧 CallbackToolClient 使用同一算法；签名覆盖原始请求体字节，
 * 因此业务侧必须用 {@link #parseAndVerify} 返回的已解析结果，不能重新读取流或重新序列化请求体。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Component
public class AgentToolCallbackVerifier {

    /**
     * 校验失败原因，controller 据此返回 401/400。
     */
    public enum Failure {
        /** 服务端未配置回调密钥。 */
        NOT_CONFIGURED,
        /** 缺少签名相关请求头。 */
        MISSING_HEADERS,
        /** 时间戳超出窗口。 */
        TIMESTAMP_OUT_OF_WINDOW,
        /** 签名不匹配。 */
        BAD_SIGNATURE,
        /** nonce 在窗口内重复使用。 */
        REPLAYED_NONCE,
        /** 请求体不是合法 JSON。 */
        BAD_BODY
    }

    /**
     * 校验结果。
     *
     * @param ok      是否通过
     * @param failure 失败原因（通过时为 null）
     * @param body    已解析的请求体（通过时非空）
     */
    public record VerificationResult(boolean ok, Failure failure, JsonNode body) {

        static VerificationResult pass(JsonNode body) {
            return new VerificationResult(true, null, body);
        }

        static VerificationResult fail(Failure failure) {
            return new VerificationResult(false, failure, null);
        }
    }

    private final AgentToolProperties properties;
    private final ObjectMapper objectMapper;
    /** nonce -> 首次出现时间（毫秒），超过窗口的条目在校验时顺手清理 */
    private final Map<String, Long> seenNonces = new ConcurrentHashMap<>();

    public AgentToolCallbackVerifier(AgentToolProperties properties, ObjectMapper objectMapper) {
        this.properties = properties;
        this.objectMapper = objectMapper;
    }

    /**
     * 校验签名并解析请求体（单读一次流，保证签名用的字节与解析用的字节完全一致）。
     */
    public VerificationResult parseAndVerify(String timestamp, String nonce, String signature, byte[] rawBody) {
        String secret = properties.getCallbackSecret();
        if (!StringUtils.hasText(secret)) {
            return VerificationResult.fail(Failure.NOT_CONFIGURED);
        }
        if (!StringUtils.hasText(timestamp) || !StringUtils.hasText(nonce) || !StringUtils.hasText(signature)) {
            return VerificationResult.fail(Failure.MISSING_HEADERS);
        }
        long ts;
        try {
            ts = Long.parseLong(timestamp.trim());
        } catch (NumberFormatException e) {
            return VerificationResult.fail(Failure.TIMESTAMP_OUT_OF_WINDOW);
        }
        long now = Instant.now().toEpochMilli();
        if (Math.abs(now - ts) > properties.getTimestampWindowMs()) {
            return VerificationResult.fail(Failure.TIMESTAMP_OUT_OF_WINDOW);
        }
        // 签名串按平台原始请求头拼接（不 trim），时间戳只用于窗口校验
        String expected = sign(secret, timestamp, nonce, rawBody);
        // 常量时间比较，避免时序侧信道
        if (!MessageDigest.isEqual(expected.getBytes(StandardCharsets.US_ASCII),
                signature.toLowerCase().getBytes(StandardCharsets.US_ASCII))) {
            return VerificationResult.fail(Failure.BAD_SIGNATURE);
        }
        evictExpiredNonces(now);
        if (seenNonces.putIfAbsent(nonce, now) != null) {
            return VerificationResult.fail(Failure.REPLAYED_NONCE);
        }
        try {
            JsonNode body = objectMapper.readTree(rawBody);
            if (body == null || !body.isObject()) {
                return VerificationResult.fail(Failure.BAD_BODY);
            }
            return VerificationResult.pass(body);
        } catch (Exception e) {
            return VerificationResult.fail(Failure.BAD_BODY);
        }
    }

    /**
     * 计算回调签名：HMAC-SHA256(secret, timestamp + "\n" + nonce + "\n" + body) 的十六进制。
     */
    public static String sign(String secret, String timestamp, String nonce, byte[] rawBody) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            mac.update((timestamp + "\n" + nonce + "\n").getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(mac.doFinal(rawBody));
        } catch (Exception e) {
            throw new IllegalStateException("计算回调签名失败", e);
        }
    }

    private void evictExpiredNonces(long now) {
        long cutoff = now - 2 * properties.getTimestampWindowMs();
        seenNonces.entrySet().removeIf(entry -> entry.getValue() < cutoff);
    }
}
