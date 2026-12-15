package com.trace.system.dto.rag;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * 向量语义检索响应。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class RagSearchResp {

    /**
     * 命中列表（按相似度降序）。
     */
    private List<RagSearchHit> hits;

    /**
     * 使用的向量模型。
     */
    private String model;

    /**
     * 向量维度。
     */
    private Integer dimensions;
}
