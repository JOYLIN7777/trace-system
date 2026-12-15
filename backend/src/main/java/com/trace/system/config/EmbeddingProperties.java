package com.trace.system.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * 向量模型（Embedding）配置。
 * <p>
 * 支持通过环境变量配置默认向量模型（EMBEDDING_API_KEY / EMBEDDING_BASE_URL / EMBEDDING_MODEL / EMBEDDING_DIMENSIONS），
 * 也支持前端请求里携带 embedding 覆盖配置（复用用户在页面里填写的服务商密钥）。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
@Component
@ConfigurationProperties(prefix = "trace.rag.embedding")
public class EmbeddingProperties {

    /**
     * 向量模型 API Key（OpenAI 兼容协议）。
     */
    private String apiKey = "";

    /**
     * 向量模型 OpenAI 兼容 Base URL，默认阿里云百炼 DashScope 兼容模式。
     */
    private String baseUrl = "https://dashscope.aliyuncs.com/compatible-mode/v1";

    /**
     * 向量模型名称，默认 text-embedding-v3（输出维度可指定 1024）。
     */
    private String model = "text-embedding-v3";

    /**
     * 向量维度，必须与数据库 vector(1024) 一致。
     */
    private Integer dimensions = 1024;
}
