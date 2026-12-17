package com.trace.system.dto.agent;

import lombok.Data;

/**
 * 智能体模型配置新增/编辑请求。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class AgentModelReq {

    /** 配置名称（展示用） */
    private String name;

    /** 服务商标识（deepseek / dashscope / hunyuan / openai / custom） */
    private String provider;

    /** OpenAI 兼容 Base URL */
    private String baseUrl;

    /** 模型名称 */
    private String model;

    /** API Key（编辑时留空表示不修改原 Key） */
    private String apiKey;

    /** 是否启用 */
    private Boolean enabled;

    /** 是否默认模型 */
    private Boolean isDefault;
}
