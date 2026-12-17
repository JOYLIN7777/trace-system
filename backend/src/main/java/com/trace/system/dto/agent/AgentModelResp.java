package com.trace.system.dto.agent;

import lombok.Data;

/**
 * 智能体模型配置响应（不含明文 API Key，只返回掩码）。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class AgentModelResp {

    /** 主键 */
    private Long id;

    /** 配置名称 */
    private String name;

    /** 服务商标识 */
    private String provider;

    /** OpenAI 兼容 Base URL */
    private String baseUrl;

    /** 模型名称 */
    private String model;

    /** 是否启用 */
    private Boolean enabled;

    /** 是否默认模型 */
    private Boolean isDefault;

    /** 是否已配置 API Key */
    private Boolean hasApiKey;

    /** API Key 掩码（如 sk-****abcd） */
    private String apiKeyMasked;

    /** 创建时间 */
    private String createTime;

    /** 更新时间 */
    private String updateTime;
}
