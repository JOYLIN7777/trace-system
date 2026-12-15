package com.trace.system.dto.rag;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * 向量语义检索命中的知识分块。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class RagSearchHit {

    /**
     * 项目编码。
     */
    private String projectCode;

    /**
     * 知识类型。
     */
    private String sourceType;

    /**
     * 知识单元唯一键（对应前端 KnowledgeItem.key）。
     */
    private String sourceId;

    /**
     * 标题。
     */
    private String title;

    /**
     * 分块正文。
     */
    private String content;

    /**
     * 跳转路由。
     */
    private String route;

    /**
     * 余弦相似度（0~1，越大越相关）。
     */
    private Double score;
}
