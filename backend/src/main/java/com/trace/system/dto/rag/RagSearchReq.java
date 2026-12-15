package com.trace.system.dto.rag;

import lombok.Data;

import java.util.List;

/**
 * 向量语义检索请求。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class RagSearchReq {

    /**
     * 查询问题/关键词。
     */
    private String query;

    /**
     * 限定项目编码（为空检索全部项目）。
     */
    private String projectCode;

    /**
     * 限定知识类型（为空不限）。
     */
    private List<String> sourceTypes;

    /**
     * 返回条数（默认 8，最大 30）。
     */
    private Integer topK;

    /**
     * 可选：请求级向量模型配置。
     */
    private EmbeddingConfigReq embedding;
}
