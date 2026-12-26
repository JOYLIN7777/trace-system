package com.trace.system.controller;

import com.trace.system.common.Result;
import com.trace.system.service.ProjectKnowledgeFeedService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * 平台知识库同步入口：trace 只把已解析的知识条目推给通用Agent平台，不在本地做向量化或检索。
 */
@RestController
@RequestMapping("/api/v1/platform/kb")
@RequiredArgsConstructor
@Tag(name = "平台知识库同步", description = "把项目知识条目同步到通用Agent平台内置知识库")
public class PlatformKnowledgeController {

    private final ProjectKnowledgeFeedService feedService;

    @Operation(summary = "同步单个项目知识到平台知识库")
    @PostMapping("/sync/{projectCode}")
    public Result<Map<String, Object>> syncProject(@PathVariable("projectCode") String projectCode) {
        return Result.success(feedService.syncProject(projectCode));
    }

    @Operation(summary = "全量同步全部项目知识到平台知识库")
    @PostMapping("/sync-all")
    public Result<Map<String, Object>> syncAll() {
        return Result.success(feedService.syncAll());
    }

    @Operation(summary = "清空平台知识库中指定项目的分片")
    @PostMapping("/clear/{projectCode}")
    public Result<Map<String, Object>> clearProject(@PathVariable("projectCode") String projectCode) {
        return Result.success(feedService.clearProject(projectCode));
    }
}
