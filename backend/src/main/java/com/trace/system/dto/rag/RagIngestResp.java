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
}
