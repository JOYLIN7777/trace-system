package com.trace.system.dto.rag;

import lombok.Data;

import java.util.List;

/**
 * 向量索引写入请求：按项目整体重建（先删后插）。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class RagIngestReq {

    /**
     * 项目编码。
     */
    private String projectCode;

    /**
     * 知识分块列表。
     */
    private List<RagChunkReq> chunks;

    /**
     * 可选：请求级向量模型配置（不传则用服务端 EMBEDDING_* 配置）。
     */
    private EmbeddingConfigReq embedding;
}
