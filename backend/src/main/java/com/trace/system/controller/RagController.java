package com.trace.system.controller;

import com.trace.system.common.Result;
import com.trace.system.dto.rag.EmbeddingConfigReq;
import com.trace.system.dto.rag.RagIngestReq;
import com.trace.system.dto.rag.RagIngestResp;
import com.trace.system.dto.rag.RagSearchReq;
import com.trace.system.dto.rag.RagSearchResp;
import com.trace.system.dto.rag.RagStatsResp;
import com.trace.system.service.RagService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * 向量知识库（RAG）接口控制器。
 * <p>
 * 提供项目档案分块写入、语义检索、索引统计、删除项目索引与向量模型连通性测试。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@RestController
@RequestMapping("/api/v1/rag")
@RequiredArgsConstructor
@Validated
@Tag(name = "向量知识库（RAG）", description = "知识分块向量化写入、语义检索与索引统计")
public class RagController {

    private final RagService ragService;

    /**
     * 写入/重建某个项目的向量索引。
     *
     * @param req 写入请求
     * @return 写入结果
     */
    @PostMapping("/ingest")
    @Operation(summary = "写入/重建项目向量索引")
    public Result<RagIngestResp> ingest(@RequestBody RagIngestReq req) {
        return Result.success(ragService.ingest(req));
    }

    /**
     * 向量语义检索。
     *
     * @param req 检索请求
     * @return 命中列表
     */
    @PostMapping("/search")
    @Operation(summary = "向量语义检索")
    public Result<RagSearchResp> search(@RequestBody RagSearchReq req) {
        return Result.success(ragService.search(req));
    }

    /**
     * 查询向量索引统计。
     *
     * @param projectCode 项目编码（可选）
     * @return 统计结果
     */
    @GetMapping("/stats")
    @Operation(summary = "查询向量索引统计")
    public Result<RagStatsResp> stats(@RequestParam(value = "projectCode", required = false) String projectCode) {
        return Result.success(ragService.stats(projectCode));
    }

    /**
     * 删除某个项目的向量索引。
     *
     * @param code 项目编码
     * @return 操作结果
     */
    @DeleteMapping("/project/{code}")
    @Operation(summary = "删除项目向量索引")
    public Result<Void> deleteProject(@PathVariable("code") String code) {
        ragService.deleteProject(code);
        return Result.success();
    }

    /**
     * 测试向量模型连通性。
     *
     * @param cfg 向量模型配置（可选，不传用服务端默认）
     * @return 测试结果
     */
    @PostMapping("/test")
    @Operation(summary = "测试向量模型连通性")
    public Result<Map<String, Object>> test(@RequestBody(required = false) EmbeddingConfigReq cfg) {
        return Result.success(ragService.test(cfg));
    }
}
