package com.trace.system.controller;

import com.trace.system.common.Result;
import com.trace.system.common.ResultCode;
import com.trace.system.dto.agent.AgentChatStreamReq;
import com.trace.system.dto.agent.AgentForkReq;
import com.trace.system.dto.agent.AgentMessageReq;
import com.trace.system.dto.agent.AgentMessageResp;
import com.trace.system.dto.agent.AgentSessionReq;
import com.trace.system.dto.agent.AgentSessionResp;
import com.trace.system.dto.agent.AgentUsageStatsResp;
import com.trace.system.dto.agent.ToolPermissionSaveReq;
import com.trace.system.exception.BusinessException;
import com.trace.system.security.AuthContext;
import com.trace.system.service.AgentChatService;
import com.trace.system.service.AgentModelService;
import com.trace.system.service.ToolPermissionRegistry;
import com.trace.system.service.ToolPermissionService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

/**
 * 智能体对话接口：会话/消息服务端持久化（含分支）、上游模型 SSE 流式代理、用量统计与工具权限注册表。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@RestController
@RequestMapping("/api/v1/agent")
@RequiredArgsConstructor
@Tag(name = "智能体对话", description = "多会话管理、会话分支、消息持久化、模型流式代理、用量统计与工具权限")
public class AgentChatController {

    private final AgentChatService agentChatService;

    private final ToolPermissionService toolPermissionService;

    private final com.trace.system.service.AgentPlatformClient agentPlatformClient;

    private final com.trace.system.config.AgentPlatformProperties agentPlatformProperties;

    /**
     * 当前用户在某项目下的会话列表。
     *
     * @param projectCode 项目编码（项目列表页为空）
     * @return 会话列表
     */
    @GetMapping("/sessions")
    @Operation(summary = "会话列表")
    public Result<List<AgentSessionResp>> listSessions(@RequestParam(value = "projectCode", required = false) String projectCode) {
        return Result.success(agentChatService.listSessions(currentUserId(), projectCode));
    }

    /**
     * 新建会话。
     *
     * @param req 创建请求
     * @return 新会话
     */
    @PostMapping("/sessions")
    @Operation(summary = "新建会话")
    public Result<AgentSessionResp> createSession(@RequestBody AgentSessionReq req) {
        return Result.success("会话已创建", agentChatService.createSession(currentUserId(), req));
    }

    /**
     * 会话分支：从原会话（全部消息或某条消息之前）复制出一个新会话。
     *
     * @param id  原会话主键
     * @param req 分支请求（可选：title、upToMessageId）
     * @return 新会话
     */
    @PostMapping("/sessions/{id}/fork")
    @Operation(summary = "会话分支（fork）")
    public Result<AgentSessionResp> forkSession(@PathVariable("id") Long id, @RequestBody(required = false) AgentForkReq req) {
        return Result.success("已创建分支会话", agentChatService.forkSession(currentUserId(), id, req));
    }

    /**
     * 重命名会话。
     *
     * @param id  会话主键
     * @param req 请求（title）
     * @return 更新后的会话
     */
    @PutMapping("/sessions/{id}")
    @Operation(summary = "重命名会话")
    public Result<AgentSessionResp> renameSession(@PathVariable("id") Long id, @RequestBody AgentSessionReq req) {
        return Result.success("会话已重命名", agentChatService.renameSession(currentUserId(), id, req.getTitle()));
    }

    /**
     * 删除会话及其消息。
     *
     * @param id 会话主键
     * @return 操作结果
     */
    @DeleteMapping("/sessions/{id}")
    @Operation(summary = "删除会话")
    public Result<Void> deleteSession(@PathVariable("id") Long id) {
        agentChatService.deleteSession(currentUserId(), id);
        return Result.success("会话已删除", null);
    }

    /**
     * 删除当前用户在某项目下的全部会话（删除项目时清理）。
     *
     * @param projectCode 项目编码
     * @return 删除的会话数
     */
    @DeleteMapping("/sessions")
    @Operation(summary = "清空项目下全部会话")
    public Result<Integer> deleteSessionsByProject(@RequestParam("projectCode") String projectCode) {
        return Result.success(agentChatService.deleteSessionsByProject(currentUserId(), projectCode));
    }

    /**
     * 会话消息列表。
     *
     * @param id 会话主键
     * @return 消息列表
     */
    @GetMapping("/sessions/{id}/messages")
    @Operation(summary = "会话消息列表")
    public Result<List<AgentMessageResp>> listMessages(@PathVariable("id") Long id) {
        return Result.success(agentChatService.listMessages(currentUserId(), id));
    }

    /**
     * 保存一条消息。
     *
     * @param id  会话主键
     * @param req 消息内容
     * @return 保存后的消息
     */
    @PostMapping("/sessions/{id}/messages")
    @Operation(summary = "保存消息")
    public Result<AgentMessageResp> saveMessage(@PathVariable("id") Long id, @RequestBody AgentMessageReq req) {
        return Result.success(agentChatService.saveMessage(currentUserId(), id, req));
    }

    /**
     * 模型对话流式代理：把上游 SSE 原样透传（带熔断、首包超时、按角色过滤工具、用量落库）。
     *
     * @param req 对话请求
     * @return SSE 流
     */
    @PostMapping(value = "/chat/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    @Operation(summary = "模型对话流式代理")
    public ResponseEntity<StreamingResponseBody> stream(@RequestBody AgentChatStreamReq req) {
        AuthContext.AuthUser user = AuthContext.get();
        Long userId = user == null ? null : user.id();
        String role = user == null ? ToolPermissionRegistry.ROLE_USER : user.role();
        // 上线规格：灰度开关启用时，对话代理到通用Agent平台（后端代理，前端零改动）
        if (agentPlatformProperties.isEnabled()) {
            StreamingResponseBody body = out -> agentPlatformClient.proxyStream(req, out, userId, role);
            return ResponseEntity.ok()
                    .contentType(MediaType.TEXT_EVENT_STREAM)
                    .cacheControl(CacheControl.noCache())
                    .header(HttpHeaders.CONNECTION, "keep-alive")
                    .header("X-Accel-Buffering", "no")
                    .body(body);
        }
        AgentModelService.ResolvedModel cfg = agentChatService.resolveChatModel(req.getModelId());
        StreamingResponseBody body = out -> agentChatService.proxyStream(cfg, req, out, userId, role);
        return ResponseEntity.ok()
                .contentType(MediaType.TEXT_EVENT_STREAM)
                .cacheControl(CacheControl.noCache())
                .header(HttpHeaders.CONNECTION, "keep-alive")
                .header("X-Accel-Buffering", "no")
                .header("X-Agent-Model-Id", String.valueOf(cfg.id()))
                .header("X-Agent-Model-Name", encodeHeader(cfg.name()))
                .header("X-Agent-Model", encodeHeader(cfg.model()))
                .header("X-Agent-Provider", cfg.provider())
                .body(body);
    }

    /**
     * 用量统计（管理员）：按时间范围返回总量、按模型、按项目、按天与最近调用记录。
     *
     * @param days 统计最近多少天（默认 30；0 表示全部）
     * @return 统计结果
     */
    @GetMapping("/usage/stats")
    @Operation(summary = "智能体用量统计（管理员）")
    public Result<AgentUsageStatsResp> usageStats(@RequestParam(value = "days", required = false, defaultValue = "30") int days) {
        requireAdmin("仅管理员可查看智能体用量统计");
        return Result.success(agentChatService.usageStats(days));
    }

    /**
     * 工具权限注册表（登录用户）：返回每个工具的用途、是否写入类与允许使用的角色。
     *
     * @return 注册表列表
     */
    @GetMapping("/tools")
    @Operation(summary = "工具权限矩阵（登录用户，数据库驱动）")
    public Result<List<Map<String, Object>>> toolPermissions() {
        return Result.success(toolPermissionService.describe());
    }

    /**
     * 工具权限矩阵（管理员编辑用）：与 /tools 返回结构一致，供「系统维护 → 权限管理」页签读取。
     *
     * @return 权限矩阵列表
     */
    @GetMapping("/tool-permissions")
    @Operation(summary = "工具权限矩阵（管理员读取）")
    public Result<List<Map<String, Object>>> getToolPermissions() {
        requireAdmin("仅管理员可查看工具权限矩阵");
        return Result.success(toolPermissionService.describe());
    }

    /**
     * 保存工具权限矩阵（管理员）：按角色设置每个工具是否允许调用，保存后立即对所有用户生效。
     *
     * @param req 权限项列表
     * @return 保存后的权限矩阵
     */
    @PutMapping("/tool-permissions")
    @Operation(summary = "保存工具权限矩阵（管理员）")
    public Result<List<Map<String, Object>>> saveToolPermissions(@RequestBody ToolPermissionSaveReq req) {
        requireAdmin("仅管理员可修改工具权限");
        return Result.success("工具权限已保存，立即生效", toolPermissionService.save(req == null ? null : req.getItems()));
    }

    private void requireAdmin(String message) {
        AuthContext.AuthUser user = AuthContext.get();
        if (user == null || !user.isAdmin()) {
            throw new BusinessException(ResultCode.FORBIDDEN.getCode(), message);
        }
    }

    private Long currentUserId() {
        AuthContext.AuthUser user = AuthContext.get();
        return user == null ? null : user.id();
    }

    private static String encodeHeader(String value) {
        return URLEncoder.encode(value == null ? "" : value, StandardCharsets.UTF_8).replace("+", "%20");
    }

    @PostMapping("/chat/tool-result")
    @Operation(summary = "回传客户端工具执行结果到通用Agent平台")
    public ResponseEntity<Map<String, Object>> submitToolResult(@RequestBody Map<String, Object> body) {
        AuthContext.AuthUser user = AuthContext.get();
        Long userId = user == null ? null : user.id();
        String role = user == null ? ToolPermissionRegistry.ROLE_USER : user.role();
        String runId = String.valueOf(body.getOrDefault("runId", ""));
        String toolCallId = String.valueOf(body.getOrDefault("toolCallId", ""));
        String result = body.get("result") == null ? "" : String.valueOf(body.get("result"));
        try {
            boolean ok = agentPlatformClient.submitToolResult(runId, toolCallId, result, userId, role);
            return ResponseEntity.ok(Map.of("ok", ok));
        } catch (Exception e) {
            return ResponseEntity.status(502).body(Map.of("ok", false, "error", String.valueOf(e.getMessage())));
        }
    }
}
