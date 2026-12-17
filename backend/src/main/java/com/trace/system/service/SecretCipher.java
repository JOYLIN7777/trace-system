package com.trace.system.service;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;

/**
 * API Key 加密工具：AES-256-GCM，密钥由配置项 trace.agent.secret 经 SHA-256 派生。
 * <p>
 * 存储格式：enc:v1:&lt;base64(iv[12] + ciphertext)&gt;。读取到不带前缀的历史明文时原样返回，兼容手工导入。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Slf4j
@Component
public class SecretCipher {

    /** 密文前缀 */
    private static final String PREFIX = "enc:v1:";

    /** GCM 初始化向量长度（字节） */
    private static final int IV_LENGTH = 12;

    /** GCM 认证标签长度（位） */
    private static final int TAG_BITS = 128;

    private final SecretKeySpec key;
    private final SecureRandom random = new SecureRandom();

    public SecretCipher(@Value("${trace.agent.secret:trace-system-agent-secret-change-me-2026}") String secret) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(secret.getBytes(StandardCharsets.UTF_8));
            this.key = new SecretKeySpec(hash, "AES");
        } catch (Exception e) {
            throw new IllegalStateException("初始化 API Key 加密密钥失败", e);
        }
    }

    /**
     * 加密明文。
     *
     * @param plain 明文（空值返回空字符串）
     * @return 密文（带前缀）
     */
    public String encrypt(String plain) {
        if (!StringUtils.hasText(plain)) {
            return "";
        }
        try {
            byte[] iv = new byte[IV_LENGTH];
            random.nextBytes(iv);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, iv));
            byte[] encrypted = cipher.doFinal(plain.trim().getBytes(StandardCharsets.UTF_8));
            byte[] out = new byte[IV_LENGTH + encrypted.length];
            System.arraycopy(iv, 0, out, 0, IV_LENGTH);
            System.arraycopy(encrypted, 0, out, IV_LENGTH, encrypted.length);
            return PREFIX + Base64.getEncoder().encodeToString(out);
        } catch (Exception e) {
            throw new IllegalStateException("API Key 加密失败", e);
        }
    }

    /**
     * 解密密文（无前缀视为历史明文原样返回）。
     *
     * @param stored 存储值
     * @return 明文（失败返回空字符串）
     */
    public String decrypt(String stored) {
        if (!StringUtils.hasText(stored)) {
            return "";
        }
        if (!stored.startsWith(PREFIX)) {
            return stored.trim();
        }
        try {
            byte[] raw = Base64.getDecoder().decode(stored.substring(PREFIX.length()));
            byte[] iv = Arrays.copyOfRange(raw, 0, IV_LENGTH);
            byte[] encrypted = Arrays.copyOfRange(raw, IV_LENGTH, raw.length);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, iv));
            return new String(cipher.doFinal(encrypted), StandardCharsets.UTF_8);
        } catch (Exception e) {
            log.warn("API Key 解密失败（密钥可能已变更）：{}", e.getMessage());
            return "";
        }
    }

    /**
     * 生成展示用掩码（只保留前 3 位与后 4 位）。
     *
     * @param plain 明文
     * @return 掩码
     */
    public String mask(String plain) {
        if (!StringUtils.hasText(plain)) {
            return "";
        }
        String s = plain.trim();
        if (s.length() <= 8) {
            return "****";
        }
        return s.substring(0, 3) + "****" + s.substring(s.length() - 4);
    }
}
