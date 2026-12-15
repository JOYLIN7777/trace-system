package com.trace.system.dto.rag;

import lombok.Data;

/**
 * 待写入向量库的知识分块。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class RagChunkReq {

    /**
     * 知识类型：interface / change / flow / term / adr / runbook / page / module / project。
     */
    private String sourceType;

    /**
     * 知识单元唯一键（与前端 KnowledgeItem.key 一致）。
     */
    private String sourceId;

    /**
     * 标题。
     */
    private String title;

    /**
     * 正文内容。
     */
    private String content;

    /**
     * 点击后跳转的前端路由。
     */
    private String route;

    /**
     * 同一知识单元内的分块序号。
     */
    private Integer chunkIndex;
}
