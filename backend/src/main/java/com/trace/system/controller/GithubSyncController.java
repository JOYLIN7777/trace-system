package com.trace.system.controller;

import com.trace.system.common.Result;
import com.trace.system.common.ResultCode;
import com.trace.system.dto.github.GithubSyncConfigReq;
import com.trace.system.dto.github.GithubSyncConfigResp;
import com.trace.system.dto.github.GithubSyncResult;
import com.trace.system.exception.BusinessException;
import com.trace.system.security.AuthContext;
import com.trace.system.service.GithubSyncService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * GitHub 增量同步配置与手动触发接口。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@RestController
@RequestMapping("/api/v1/github")
@RequiredArgsConstructor
@Tag(name = "GitHub 增量同步", description = "手动重新同步与后端定时轮询共用同一条增量链路")
public class GithubSyncController {

    private final GithubSyncService githubSyncService;

    @GetMapping("/configs")
    @Operation(summary = "列出项目的 GitHub 同步配置")
    public Result<List<GithubSyncConfigResp>> listConfigs() {
        return Result.success(githubSyncService.listConfigs());
    }

    @GetMapping("/configs/{projectCode}")
    @Operation(summary = "读取单个项目的同步配置")
    public Result<GithubSyncConfigResp> getConfig(@PathVariable("projectCode") String projectCode) {
        return Result.success(githubSyncService.getConfig(projectCode));
    }

    @PutMapping("/configs/{projectCode}")
    @Operation(summary = "保存同步配置（管理员）")
    public Result<GithubSyncConfigResp> saveConfig(@PathVariable("projectCode") String projectCode,
                                                   @RequestBody GithubSyncConfigReq req) {
        requireAdmin("仅管理员可修改 GitHub 同步配置");
        return Result.success("同步配置已保存", githubSyncService.saveConfig(projectCode, req));
    }

    @DeleteMapping("/configs/{projectCode}")
    @Operation(summary = "删除同步配置（管理员）")
    public Result<Void> deleteConfig(@PathVariable("projectCode") String projectCode) {
        requireAdmin("仅管理员可删除 GitHub 同步配置");
        githubSyncService.deleteConfig(projectCode);
        return Result.success();
    }

    @GetMapping("/logs")
    @Operation(summary = "查询同步历史")
    public Result<List<Map<String, Object>>> logs(@RequestParam(value = "projectCode", required = false) String projectCode,
                                                  @RequestParam(value = "limit", defaultValue = "20") int limit) {
        return Result.success(githubSyncService.listLogs(projectCode, limit));
    }

    @PostMapping("/sync/{projectCode}")
    @Operation(summary = "立即重新同步该项目的 GitHub 新提交")
    public Result<GithubSyncResult> sync(@PathVariable("projectCode") String projectCode) {
        return Result.success(githubSyncService.syncNow(projectCode));
    }

    @PostMapping("/sync-all")
    @Operation(summary = "触发全部已启用配置的同步（管理员）")
    public Result<List<GithubSyncResult>> syncAll() {
        requireAdmin("仅管理员可批量触发同步");
        List<GithubSyncResult> results = new java.util.ArrayList<>();
        for (GithubSyncConfigResp c : githubSyncService.listConfigs()) {
            if (!Boolean.TRUE.equals(c.getEnabled())) continue;
            try {
                results.add(githubSyncService.syncNow(c.getProjectCode()));
            } catch (Exception e) {
                GithubSyncResult failed = new GithubSyncResult();
                failed.setProjectCode(c.getProjectCode());
                failed.setNewCommits(0);
                failed.setMessage("同步失败：" + e.getMessage());
                failed.setAdded(List.of());
                results.add(failed);
            }
        }
        return Result.success(results);
    }

    private void requireAdmin(String message) {
        AuthContext.AuthUser user = AuthContext.get();
        if (user == null || !user.isAdmin()) {
            throw new BusinessException(ResultCode.FORBIDDEN.getCode(), message);
        }
    }
}
