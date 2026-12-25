package com.trace.system.security;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.HexFormat;

/**
 * 服务间内部请求验签（与通用Agent平台 ServiceSigner 对齐）：
 * HMAC-SHA256(secret, serviceId\ntimestamp\nnonce\nuserId\ntenantId\nrolesCsv\nbody)。
 * 用 MessageDigest.isEqual 做常量时间比较，防时序攻击；校验时间戳窗口防重放。
 *
 * @author 追溯系统研发组
 */
@Component
public class InternalServiceSigner {

    private final String secret;
    private final long windowMs;

    public InternalServiceSigner(
            @Value("${trace.agent-tools.internal-secret:}") String secret,
            @Value("${trace.agent-tools.timestamp-window-ms:300000}") long windowMs) {
        this.secret = secret;
        this.windowMs = windowMs;
    }

    /** 校验签名与时间戳；secret 未配置时一律拒绝（fail-closed）。 */
    public boolean verify(String serviceId, String timestamp, String nonce, String userId,
                          String tenantId, String rolesCsv, String body, String sign) {
        if (secret == null || secret.isBlank() || sign == null || sign.isBlank()
                || timestamp == null || nonce == null || serviceId == null) {
            return false;
        }
        try {
            long ts = Long.parseLong(timestamp);
            long now = System.currentTimeMillis();
            if (Math.abs(now - ts) > windowMs) {
                return false; // 超出时间窗口，拒绝重放
            }
            String payload = serviceId + "\n" + timestamp + "\n" + nonce + "\n"
                    + nz(userId) + "\n" + nz(tenantId) + "\n" + nz(rolesCsv) + "\n" + nz(body);
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            String expected = HexFormat.of().formatHex(mac.doFinal(payload.getBytes(StandardCharsets.UTF_8)));
            return MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8),
                    sign.getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            return false;
        }
    }

    private static String nz(String v) {
        return v == null ? "" : v;
    }
}
