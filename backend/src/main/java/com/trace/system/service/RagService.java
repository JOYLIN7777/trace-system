package com.trace.system.service;

import com.trace.system.common.ResultCode;
import com.trace.system.dto.rag.RagChunkReq;
import com.trace.system.dto.rag.RagIngestReq;
import com.trace.system.dto.rag.RagIngestResp;
import com.trace.system.dto.rag.RagSearchHit;
import com.trace.system.dto.rag.RagSearchReq;
import com.trace.system.dto.rag.RagSearchResp;
import com.trace.system.dto.rag.RagStatsResp;
import com.trace.system.exception.BusinessException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 向量知识库（RAG）服务：项目档案分块写入 pgvector、余弦相似度语义检索、索引统计与删除。
 * <p>
 * 使用 JdbcTemplate 直接操作 knowledge_chunk 表（embedding 列为 pgvector vector(1024)），
 * 向量以文本格式 [v1,v2,...] 传入并 CAST 成 vector。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class RagService {

    /**
     * 单次写入最大分块数。
     */
    private static final int MAX_CHUNKS_PER_INGEST = 1500;

    /**
     * 正文最大存储字符数。
     */
    private static final int MAX_CONTENT_CHARS = 8000;

    private final JdbcTemplate jdbcTemplate;
    private final EmbeddingService embeddingService;

    /**
     * 写入某个项目的向量索引（增量）：
     * <ul>
     *   <li>按分块键（sourceType|sourceId|chunkIndex）对比已有内容哈希，未变化的分块直接复用已有向量，不调用 Embedding；</li>
     *   <li>仅对新增/内容变化的分块调用 Embedding 并 upsert；</li>
     *   <li>默认（append 不为 true）为整体替换语义：删除不在本次提交集合中的旧分块；</li>
     *   <li>分批提交时后续批次传 append=true 不删除，最后一批传 prune=true + keepKeys 清理旧分块。</li>
     * </ul>
     *
     * @param req 写入请求
     * @return 写入结果
     */
    @Transactional(rollbackFor = Exception.class)
    public RagIngestResp ingest(RagIngestReq req) {
        if (req == null || !StringUtils.hasText(req.getProjectCode())) {
            throw new BusinessException(ResultCode.PARAM_VALIDATE_FAILED.getCode(), "projectCode 不能为空");
        }
        if (req.getChunks() == null || req.getChunks().isEmpty()) {
            throw new BusinessException(ResultCode.PARAM_VALIDATE_FAILED.getCode(), "chunks 不能为空");
        }
        if (req.getChunks().size() > MAX_CHUNKS_PER_INGEST) {
            throw new BusinessException(ResultCode.PARAM_VALIDATE_FAILED.getCode(),
                    "单次最多写入 " + MAX_CHUNKS_PER_INGEST + " 个分块，当前 " + req.getChunks().size() + " 个，请按知识类型分批提交");
        }
        String projectCode = req.getProjectCode().trim();
        List<RagChunkReq> chunks = new ArrayList<>();
        for (RagChunkReq c : req.getChunks()) {
            if (c != null && StringUtils.hasText(c.getContent())) {
                chunks.add(c);
            }
        }
        if (chunks.isEmpty()) {
            throw new BusinessException(ResultCode.PARAM_VALIDATE_FAILED.getCode(), "没有有效的分块（content 均为空）");
        }

        EmbeddingService.ResolvedConfig cfg = embeddingService.resolve(req.getEmbedding());
        boolean append = Boolean.TRUE.equals(req.getAppend());
        boolean prune = Boolean.TRUE.equals(req.getPrune());

        // 1. 读取已有分块（键 → 主键 + 内容哈希 + 向量文本），用于增量复用
        Map<String, ExistingChunk> existing = new HashMap<>();
        jdbcTemplate.query(
                "SELECT id, source_type, source_id, chunk_index, content_hash, embedding::text AS embedding_text "
                        + "FROM knowledge_chunk WHERE project_code = ?",
                ps -> ps.setString(1, projectCode),
                (RowCallbackHandler) rs -> existing.put(
                        chunkKey(rs.getString("source_type"), rs.getString("source_id"), rs.getInt("chunk_index")),
                        new ExistingChunk(rs.getLong("id"), rs.getString("content_hash"), rs.getString("embedding_text"))));

        // 2. 规整分块元数据，按哈希判断哪些分块需要重新向量化
        List<PreparedChunk> prepared = new ArrayList<>(chunks.size());
        List<Integer> needEmbedIdx = new ArrayList<>();
        List<String> needEmbedInputs = new ArrayList<>();
        int reused = 0;
        for (int i = 0; i < chunks.size(); i++) {
            RagChunkReq c = chunks.get(i);
            String content = truncate(c.getContent().trim(), MAX_CONTENT_CHARS);
            String title = truncate(firstNonBlank(c.getTitle(), "未命名"), 300);
            String sourceType = truncate(firstNonBlank(c.getSourceType(), "unknown"), 32);
            String sourceId = truncate(firstNonBlank(c.getSourceId(), "chunk-" + i), 255);
            int chunkIndex = c.getChunkIndex() == null ? 0 : c.getChunkIndex();
            String route = c.getRoute() == null ? null : truncate(c.getRoute(), 500);
            String embedInput = (title.isEmpty() ? "" : title + "\n") + content;
            String contentHash = sha256(content);
            String inputHash = sha256(embedInput);
            String key = chunkKey(sourceType, sourceId, chunkIndex);
            ExistingChunk old = existing.get(key);
            // 兼容历史数据：旧记录的 content_hash 是正文哈希（sha256(content)），内容未变时同样可以复用
            boolean canReuse = old != null
                    && old.embeddingText() != null && !old.embeddingText().isBlank()
                    && (inputHash.equals(old.contentHash()) || contentHash.equals(old.contentHash()));
            if (canReuse) {
                reused++;
            } else {
                needEmbedIdx.add(prepared.size());
                needEmbedInputs.add(embedInput);
            }
            prepared.add(new PreparedChunk(sourceType, sourceId, chunkIndex, title, content, route, inputHash, key));
        }

        // 3. 仅对新增/变化的分块调用 Embedding
        Map<Integer, float[]> vectorByIndex = new HashMap<>();
        if (!needEmbedInputs.isEmpty()) {
            long t0 = System.currentTimeMillis();
            List<float[]> vectors = embeddingService.embed(needEmbedInputs, req.getEmbedding());
            for (int k = 0; k < needEmbedIdx.size(); k++) {
                vectorByIndex.put(needEmbedIdx.get(k), vectors.get(k));
            }
            log.info("增量向量化完成：project={}, embedded={}, reused={}, model={}, cost={}ms",
                    projectCode, needEmbedInputs.size(), reused, cfg.model(), System.currentTimeMillis() - t0);
        } else {
            log.info("向量索引无变化：project={}, chunks={}，全部复用已有向量", projectCode, prepared.size());
        }

        // 4. 写入：复用分块只更新元数据（不回写向量），新/变化分块 upsert 向量
        String upsertSql = "INSERT INTO knowledge_chunk "
                + "(project_code, source_type, source_id, title, content, route, chunk_index, embedding, content_hash) "
                + "VALUES (?, ?, ?, ?, ?, ?, ?, CAST(? AS vector), ?) "
                + "ON CONFLICT (project_code, source_type, source_id, chunk_index) DO UPDATE SET "
                + "title = EXCLUDED.title, content = EXCLUDED.content, route = EXCLUDED.route, "
                + "embedding = EXCLUDED.embedding, content_hash = EXCLUDED.content_hash, update_time = CURRENT_TIMESTAMP";
        String updateSql = "UPDATE knowledge_chunk SET title = ?, content = ?, route = ?, content_hash = ?, "
                + "update_time = CURRENT_TIMESTAMP "
                + "WHERE project_code = ? AND source_type = ? AND source_id = ? AND chunk_index = ?";
        List<Object[]> upserts = new ArrayList<>();
        List<Object[]> updates = new ArrayList<>();
        Set<String> submittedKeys = new HashSet<>();
        for (int i = 0; i < prepared.size(); i++) {
            PreparedChunk p = prepared.get(i);
            submittedKeys.add(p.key());
            float[] vec = vectorByIndex.get(i);
            if (vec != null) {
                upserts.add(new Object[]{
                        projectCode, p.sourceType(), p.sourceId(), p.title(), p.content(),
                        p.route(), p.chunkIndex(), toVectorLiteral(vec), p.contentHash()
                });
            } else {
                updates.add(new Object[]{
                        p.title(), p.content(), p.route(), p.contentHash(),
                        projectCode, p.sourceType(), p.sourceId(), p.chunkIndex()
                });
            }
        }
        if (!updates.isEmpty()) {
            jdbcTemplate.batchUpdate(updateSql, updates);
        }
        if (!upserts.isEmpty()) {
            jdbcTemplate.batchUpdate(upsertSql, upserts);
        }

        // 5. 清理不再存在的旧分块（整体替换模式，或分批提交的最后一批 prune=true）
        if (!append || prune) {
            Set<String> keep = new HashSet<>(submittedKeys);
            if (append && req.getKeepKeys() != null) {
                keep.addAll(req.getKeepKeys());
            }
            List<Object[]> staleIds = new ArrayList<>();
            for (Map.Entry<String, ExistingChunk> e : existing.entrySet()) {
                if (!keep.contains(e.getKey())) {
                    staleIds.add(new Object[]{e.getValue().id()});
                }
            }
            if (!staleIds.isEmpty()) {
                jdbcTemplate.batchUpdate("DELETE FROM knowledge_chunk WHERE id = ?", staleIds);
            }
        }

        return new RagIngestResp(projectCode, prepared.size(), cfg.model(), cfg.dimensions(),
                reused, prepared.size() - reused);
    }

    private static String chunkKey(String sourceType, String sourceId, int chunkIndex) {
        return sourceType + "|" + sourceId + "|" + chunkIndex;
    }

    private record ExistingChunk(long id, String contentHash, String embeddingText) {
    }

    private record PreparedChunk(String sourceType, String sourceId, int chunkIndex, String title,
                                 String content, String route, String contentHash, String key) {
    }

    /**
     * 向量语义检索：把问题向量化后按余弦相似度返回 topK 分块。
     *
     * @param req 检索请求
     * @return 命中列表
     */
    public RagSearchResp search(RagSearchReq req) {
        if (req == null || !StringUtils.hasText(req.getQuery())) {
            throw new BusinessException(ResultCode.PARAM_VALIDATE_FAILED.getCode(), "query 不能为空");
        }
        EmbeddingService.ResolvedConfig cfg = embeddingService.resolve(req.getEmbedding());
        List<float[]> vecs = embeddingService.embed(List.of(req.getQuery().trim()), req.getEmbedding());
        String vec = toVectorLiteral(vecs.get(0));
        int topK = req.getTopK() == null ? 8 : Math.min(Math.max(req.getTopK(), 1), 30);

        StringBuilder sql = new StringBuilder(
                "SELECT project_code, source_type, source_id, title, content, route, "
                        + "1 - (embedding <=> CAST(? AS vector)) AS score "
                        + "FROM knowledge_chunk WHERE embedding IS NOT NULL");
        List<Object> params = new ArrayList<>();
        params.add(vec);
        if (StringUtils.hasText(req.getProjectCode())) {
            sql.append(" AND project_code = ?");
            params.add(req.getProjectCode().trim());
        }
        if (req.getSourceTypes() != null && !req.getSourceTypes().isEmpty()) {
            sql.append(" AND source_type IN (");
            for (int i = 0; i < req.getSourceTypes().size(); i++) {
                sql.append(i == 0 ? "?" : ", ?");
                params.add(req.getSourceTypes().get(i));
            }
            sql.append(")");
        }
        sql.append(" ORDER BY embedding <=> CAST(? AS vector) LIMIT ?");
        params.add(vec);
        params.add(topK);

        List<RagSearchHit> hits = jdbcTemplate.query(
                sql.toString(),
                ps -> {
                    for (int i = 0; i < params.size(); i++) {
                        ps.setObject(i + 1, params.get(i));
                    }
                },
                (rs, rowNum) -> new RagSearchHit(
                        rs.getString("project_code"),
                        rs.getString("source_type"),
                        rs.getString("source_id"),
                        rs.getString("title"),
                        rs.getString("content"),
                        rs.getString("route"),
                        rs.getDouble("score")
                ));
        return new RagSearchResp(hits, cfg.model(), cfg.dimensions());
    }

    /**
     * 查询向量索引统计（可按项目过滤）。
     *
     * @param projectCode 项目编码，可为空
     * @return 统计结果
     */
    public RagStatsResp stats(String projectCode) {
        List<Map<String, Object>> rows;
        if (StringUtils.hasText(projectCode)) {
            rows = jdbcTemplate.queryForList(
                    "SELECT project_code, COUNT(*) AS cnt, MAX(update_time) AS updated_at "
                            + "FROM knowledge_chunk WHERE project_code = ? GROUP BY project_code",
                    projectCode.trim());
        } else {
            rows = jdbcTemplate.queryForList(
                    "SELECT project_code, COUNT(*) AS cnt, MAX(update_time) AS updated_at "
                            + "FROM knowledge_chunk GROUP BY project_code ORDER BY project_code");
        }
        List<RagStatsResp.ProjectStat> projects = new ArrayList<>();
        long total = 0L;
        for (Map<String, Object> row : rows) {
            long cnt = row.get("cnt") == null ? 0L : ((Number) row.get("cnt")).longValue();
            total += cnt;
            Object updated = row.get("updated_at");
            projects.add(new RagStatsResp.ProjectStat(
                    String.valueOf(row.get("project_code")),
                    cnt,
                    updated == null ? null : updated.toString()));
        }
        EmbeddingService.ResolvedConfig cfg = embeddingService.tryResolve(null);
        return new RagStatsResp(
                total,
                projects,
                cfg != null,
                cfg != null ? cfg.model() : null,
                cfg != null ? cfg.dimensions() : EmbeddingService.FIXED_DIMENSIONS);
    }

    /**
     * 删除某个项目的全部向量分块。
     *
     * @param projectCode 项目编码
     */
    public void deleteProject(String projectCode) {
        if (!StringUtils.hasText(projectCode)) {
            return;
        }
        jdbcTemplate.update("DELETE FROM knowledge_chunk WHERE project_code = ?", projectCode.trim());
    }

    /**
     * 测试向量模型连通性（写入一条测试文本并返回向量维度与耗时）。
     *
     * @param override 请求级配置
     * @return 测试结果
     */
    public Map<String, Object> test(com.trace.system.dto.rag.EmbeddingConfigReq override) {
        EmbeddingService.ResolvedConfig cfg = embeddingService.resolve(override);
        long t0 = System.currentTimeMillis();
        List<float[]> vecs = embeddingService.embed(List.of("向量检索连通性测试"), override);
        return Map.of(
                "ok", true,
                "model", cfg.model(),
                "dimensions", vecs.get(0).length,
                "latencyMs", System.currentTimeMillis() - t0);
    }

    private static String toVectorLiteral(float[] vec) {
        StringBuilder sb = new StringBuilder(vec.length * 10 + 2);
        sb.append('[');
        for (int i = 0; i < vec.length; i++) {
            if (i > 0) {
                sb.append(',');
            }
            sb.append(vec[i]);
        }
        sb.append(']');
        return sb.toString();
    }

    private static String firstNonBlank(String s, String fallback) {
        return StringUtils.hasText(s) ? s.trim() : fallback;
    }

    private static String truncate(String s, int max) {
        if (s == null) {
            return "";
        }
        return s.length() <= max ? s : s.substring(0, max);
    }

    private static String sha256(String text) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(text.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(String.format("%02x", b));
            }
            return sb.toString();
        } catch (Exception e) {
            return null;
        }
    }
}
