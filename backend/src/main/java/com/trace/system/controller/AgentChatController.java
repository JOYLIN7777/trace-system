package com.trace.system.controller;

import com.trace.system.common.Result;
import com.trace.system.dto.agent.AgentChatStreamReq;
import com.trace.system.dto.agent.AgentMessageReq;
import com.trace.system.dto.agent.AgentMessageResp;
import com.trace.system.dto.agent.AgentSessionReq;
import com.trace.system.dto.agent.AgentSessionResp;
import com.trace.system.security.AuthContext;
import com.trace.system.service.AgentChatService;
import com.trace.system.service.AgentModelService;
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

/**
 * 智能体对话接口：会话/消息服务端持久化 + 上游模型 SSE 流式代理。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@RestController
@RequestMapping("/api/v1/agent")
@RequiredArgsConstructor
@Tag(name = "智能体对话", description = "多会话管理、消息持久化、模型流式代理")
public class AgentChatController {

    private final AgentChatService agentChatService;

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
     * 模型对话流式代理：把上游 SSE 原样透传（带熔断、首包超时、用量落库）。
     *
     * @param req 对话请求
     * @return SSE 流
     */
    @PostMapping(value = "/chat/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    @Operation(summary = "模型对话流式代理")
    public ResponseEntity<StreamingResponseBody> stream(@RequestBody AgentChatStreamReq req) {
        AuthContext.AuthUser user = AuthContext.get();
        Long userId = user == null ? null : user.id();
        AgentModelService.ResolvedModel cfg = agentChatService.resolveChatModel(req.getModelId());
        StreamingResponseBody body = out -> agentChatService.proxyStream(cfg, req, out, userId);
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

    private Long currentUserId() {
        AuthContext.AuthUser user = AuthContext.get();
        return user == null ? null : user.id();
    }

    private static String encodeHeader(String value) {
        return URLEncoder.encode(value == null ? "" : value, StandardCharsets.UTF_8).replace("+", "%20");
    }
}
