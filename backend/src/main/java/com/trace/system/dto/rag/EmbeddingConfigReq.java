package com.trace.system.dto.rag;

import lombok.Data;

/**
 * 向量模型配置覆盖（请求级，可为空表示使用服务端默认配置）。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class EmbeddingConfigReq {

    /**
     * 向量模型 API Key。
     */
    private String apiKey;

    /**
     * OpenAI 兼容 Base URL（如 https://dashscope.aliyuncs.com/compatible-mode/v1）。
     */
    private String baseUrl;

    /**
     * 向量模型名称（如 text-embedding-v3）。
     */
    private String model;

    /**
     * 向量维度（仅支持 1024）。
     */
    private Integer dimensions;
}
