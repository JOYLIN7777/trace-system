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
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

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
     * 重建某个项目的向量索引：先删除该项目旧分块，再批量写入新分块与向量。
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
        List<String> inputs = new ArrayList<>(chunks.size());
        for (RagChunkReq c : chunks) {
            String title = c.getTitle() == null ? "" : c.getTitle().trim();
            inputs.add((title.isEmpty() ? "" : title + "\n") + c.getContent().trim());
        }
        long t0 = System.currentTimeMillis();
        List<float[]> vectors = embeddingService.embed(inputs, req.getEmbedding());
        log.info("向量化完成：project={}, chunks={}, model={}, cost={}ms",
                projectCode, chunks.size(), cfg.model(), System.currentTimeMillis() - t0);

        jdbcTemplate.update("DELETE FROM knowledge_chunk WHERE project_code = ?", projectCode);

        String sql = "INSERT INTO knowledge_chunk "
                + "(project_code, source_type, source_id, title, content, route, chunk_index, embedding, content_hash) "
                + "VALUES (?, ?, ?, ?, ?, ?, ?, CAST(? AS vector), ?)";
        List<Object[]> args = new ArrayList<>(chunks.size());
        for (int i = 0; i < chunks.size(); i++) {
            RagChunkReq c = chunks.get(i);
            String content = truncate(c.getContent().trim(), MAX_CONTENT_CHARS);
            args.add(new Object[]{
                    projectCode,
                    truncate(firstNonBlank(c.getSourceType(), "unknown"), 32),
                    truncate(firstNonBlank(c.getSourceId(), "chunk-" + i), 255),
                    truncate(firstNonBlank(c.getTitle(), "未命名"), 300),
                    content,
                    c.getRoute() == null ? null : truncate(c.getRoute(), 500),
                    c.getChunkIndex() == null ? 0 : c.getChunkIndex(),
                    toVectorLiteral(vectors.get(i)),
                    sha256(content)
            });
        }
        jdbcTemplate.batchUpdate(sql, args);
        return new RagIngestResp(projectCode, chunks.size(), cfg.model(), cfg.dimensions());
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
