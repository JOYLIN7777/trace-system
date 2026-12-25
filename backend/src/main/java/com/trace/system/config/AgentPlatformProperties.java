package com.trace.system.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * 通用Agent平台对接配置（trace.agent-platform）。
 * <p>
 * trace-system 作为业务系统接入通用Agent平台：后端代理转发对话请求，
 * 前端仍消费 OpenAI 格式 SSE，由代理层做事件协议转换。
 * </p>
 * <ul>
 *   <li>{@code baseUrl}：平台地址，如 http://agent-platform:8090</li>
 *   <li>{@code apiKey}：平台应用 API Key（对应 ag_app.api_key_hash），不入库不入仓</li>
 *   <li>{@code userJwtSecret}：签发用户JWT的HS256密钥，须与平台 ag_app.user_jwt_secret 一致</li>
 *   <li>{@code tenantId / appId}：接入租户与应用，须与平台 ag_app 注册一致</li>
 * </ul>
 *
 * @author 追溯系统研发组
 */
@Data
@Component
@ConfigurationProperties(prefix = "trace.agent-platform")
public class AgentPlatformProperties {

    /** 是否启用通用Agent平台代理（默认关闭，灰度切换用） */
    private boolean enabled = false;

    /** 通用Agent平台基址 */
    private String baseUrl = "http://localhost:8090";

    /** 平台应用 API Key（环境变量 AGENT_PLATFORM_API_KEY） */
    private String apiKey = "";

    /** 用户JWT HS256 签名密钥（环境变量 AGENT_PLATFORM_USER_JWT_SECRET，与平台 ag_app.user_jwt_secret 一致） */
    private String userJwtSecret = "";

    /** 租户ID */
    private String tenantId = "default";

    /** 应用ID（平台 ag_app 注册的 trace-system 应用） */
    private String appId = "trace-system";

    /** 默认Agent ID（留空用平台默认） */
    private String agentId = "trace-assistant";

    /** 连接超时（毫秒） */
    private int connectTimeoutMs = 3000;

    /** 读取超时（毫秒，SSE流式需覆盖长连接） */
    private int readTimeoutMs = 120000;
}
