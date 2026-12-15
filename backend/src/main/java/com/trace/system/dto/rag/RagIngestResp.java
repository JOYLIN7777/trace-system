package com.trace.system.dto.rag;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * 向量索引写入结果。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class RagIngestResp {

    /**
     * 项目编码。
     */
    private String projectCode;

    /**
     * 已写入分块数。
     */
    private Integer chunks;

    /**
     * 使用的向量模型。
     */
    private String model;

    /**
     * 向量维度。
     */
    private Integer dimensions;

    /**
     * 复用已有向量的分块数（内容未变化，跳过 Embedding 调用）。
     */
    private Integer reused;

    /**
     * 本次新调用 Embedding 向量化的分块数。
     */
    private Integer embedded;
}
