package com.trace.system.dto.agent;

import lombok.Data;

/**
 * 模型连接测试请求：已保存模型可只传 modelId（用库中 Key），未保存时可传完整配置。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class AgentModelTestReq {

    /** 已保存的模型主键（可选） */
    private Long modelId;

    /** 服务商 */
    private String provider;

    /** Base URL */
    private String baseUrl;

    /** 模型名称 */
    private String model;

    /** API Key（可选，留空且传了 modelId 时使用库中已保存的 Key） */
    private String apiKey;
}
