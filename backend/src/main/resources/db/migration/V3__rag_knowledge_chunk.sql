-- 向量知识库（RAG）：知识分块 + pgvector 向量
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS knowledge_chunk (
    id           BIGSERIAL PRIMARY KEY,
    project_code VARCHAR(64)  NOT NULL,
    source_type  VARCHAR(32)  NOT NULL,
    source_id    VARCHAR(255) NOT NULL,
    title        VARCHAR(300) NOT NULL,
    content      TEXT         NOT NULL,
    route        VARCHAR(500),
    chunk_index  INTEGER      NOT NULL DEFAULT 0,
    embedding    vector(1024),
    content_hash VARCHAR(64),
    create_time  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_knowledge_chunk UNIQUE (project_code, source_type, source_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_knowledge_chunk_project ON knowledge_chunk (project_code);
CREATE INDEX IF NOT EXISTS idx_knowledge_chunk_type ON knowledge_chunk (source_type);
CREATE INDEX IF NOT EXISTS idx_knowledge_chunk_embedding ON knowledge_chunk USING hnsw (embedding vector_cosine_ops);

COMMENT ON TABLE knowledge_chunk IS '向量知识库分块表（接口/变更/业务链路/术语/ADR/运维/前端页面等档案的向量化分块）';
COMMENT ON COLUMN knowledge_chunk.id IS '主键';
COMMENT ON COLUMN knowledge_chunk.project_code IS '所属项目编码';
COMMENT ON COLUMN knowledge_chunk.source_type IS '知识类型（interface/change/flow/term/adr/runbook/page/module/project）';
COMMENT ON COLUMN knowledge_chunk.source_id IS '知识单元唯一键（与前端 KnowledgeItem.key 一致，如 interface:water-kb-rag:API-XXX）';
COMMENT ON COLUMN knowledge_chunk.title IS '标题';
COMMENT ON COLUMN knowledge_chunk.content IS '分块正文（用于语义检索与展示）';
COMMENT ON COLUMN knowledge_chunk.route IS '点击后跳转的前端路由';
COMMENT ON COLUMN knowledge_chunk.chunk_index IS '同一知识单元内的分块序号（0 开始）';
COMMENT ON COLUMN knowledge_chunk.embedding IS '向量（1024 维，余弦相似度检索）';
COMMENT ON COLUMN knowledge_chunk.content_hash IS '正文哈希（用于判断是否需要重新向量化）';
COMMENT ON COLUMN knowledge_chunk.create_time IS '创建时间';
COMMENT ON COLUMN knowledge_chunk.update_time IS '更新时间';
