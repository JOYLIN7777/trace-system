package com.trace.system.dto.rag;

import lombok.Data;

import java.util.List;

/**
 * 向量索引写入请求：支持整体重建与分批增量写入。
 * <p>
 * 默认（append 为空/false）为整体替换语义：按分块键做增量 upsert（未变化的分块复用已有向量），
 * 并删除不在本次提交集合中的旧分块；分批提交时后续批次传 append=true 只做增量 upsert，
 * 最后一批传 prune=true 并携带全量分块键 keepKeys，用于清理已不存在的旧分块。
 * </p>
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

    /**
     * 是否追加写入（分批提交时后续批次传 true：只做增量写入，不删除未提交的旧分块）。
     */
    private Boolean append;

    /**
     * 是否清理不在 keepKeys 中的旧分块（分批提交的最后一批传 true）。
     */
    private Boolean prune;

    /**
     * 全量分块键集合（格式 sourceType|sourceId|chunkIndex），prune=true 时用于删除已不存在的旧分块。
     */
    private List<String> keepKeys;
}
