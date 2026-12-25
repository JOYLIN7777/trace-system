package com.trace.system.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * 通用Agent平台业务工具回调配置（trace.agent-tools）。
 * <p>
 * 平台通过 {@code POST /agent-tools/{toolName}} 回调本系统，请求头带
 * X-Agent-Timestamp / X-Agent-Nonce / X-Agent-Signature，签名算法：
 * HMAC-SHA256(secret, timestamp + "\n" + nonce + "\n" + 原始请求体)，结果小写十六进制。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
@Component
@ConfigurationProperties(prefix = "trace.agent-tools")
public class AgentToolProperties {

    /**
     * 与平台约定的HMAC签名密钥（环境变量 AGENT_TOOL_CALLBACK_SECRET）。
     * 为空时回调端点拒绝全部请求（fail-closed），避免误用默认密钥被伪造调用。
     */
    private String callbackSecret = "";

    /**
     * 允许的时间戳偏差窗口（毫秒），超出窗口视为重放请求。
     */
    private long timestampWindowMs = 300_000;
}
