package com.trace.system.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.common.ResultCode;
import com.trace.system.dto.agent.AgentChatStreamReq;
import com.trace.system.dto.agent.AgentForkReq;
import com.trace.system.dto.agent.AgentMessageReq;
import com.trace.system.dto.agent.AgentMessageResp;
import com.trace.system.dto.agent.AgentSessionReq;
import com.trace.system.dto.agent.AgentSessionResp;
import com.trace.system.dto.agent.AgentUsageStatsResp;
import com.trace.system.exception.BusinessException;
import com.trace.system.mapper.AgentChatMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 智能体对话服务：会话/消息服务端持久化（按用户 + 项目隔离）+ 上游模型流式代理 + 用量统计。
 * <p>
 * 代理层统一负责：API Key 不出服务端、首包超时、熔断与模型回退、按角色过滤工具、错误中文分类、token 用量落库。
 * 上游 SSE 原样透传给前端，前端沿用同一套流式解析与 function-calling 循环。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class AgentChatService {

    /** 首包（响应头）超时秒数 */
    private static final long FIRST_BYTE_TIMEOUT_SECONDS = 60;

    /** 复用的 HTTP 客户端（只读上游流式响应） */
    private static final HttpClient HTTP_CLIENT = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

    /** 透传内容尾部保留长度（用于解析 usage） */
    private static final int TAIL_LIMIT = 32 * 1024;

    private static final Pattern PROMPT_TOKENS = Pattern.compile("\"prompt_tokens\"\\s*:\\s*(\\d+)");
    private static final Pattern COMPLETION_TOKENS = Pattern.compile("\"completion_tokens\"\\s*:\\s*(\\d+)");
    private static final Pattern TOTAL_TOKENS = Pattern.compile("\"total_tokens\"\\s*:\\s*(\\d+)");

    private final AgentChatMapper chatMapper;
    private final AgentModelService modelService;
    private final AgentCircuitBreaker circuitBreaker;
    private final ToolPermissionService toolPermissionService;
    private final ObjectMapper objectMapper;

    // ==================== 会话 ====================

    /**
     * 当前用户在某项目下的会话列表。
     *
     * @param userId      用户主键
     * @param projectCode 项目编码
     * @return 会话列表
     */
    public List<AgentSessionResp> listSessions(Long userId, String projectCode) {
        String code = projectCode == null ? "" : projectCode.trim();
        return toSessionRespList(chatMapper.listSessions(userId, code));
    }

    /**
     * 新建会话。
     *
     * @param userId 用户主键
     * @param req    创建请求
     * @return 新会话
     */
    @Transactional(rollbackFor = Exception.class)
    public AgentSessionResp createSession(Long userId, AgentSessionReq req) {
        String projectCode = req.getProjectCode() == null ? "" : req.getProjectCode().trim();
        String title = StringUtils.hasText(req.getTitle()) ? req.getTitle().trim() : "新对话";
        if (title.length() > 60) {
            title = title.substring(0, 60);
        }
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("userId", userId);
        row.put("projectCode", projectCode);
        row.put("title", title);
        row.put("parentSessionId", null);
        row.put("forkFromMessageId", null);
        chatMapper.insertSession(row);
        Object id = row.get("id");
        return toSessionResp(chatMapper.selectSession(((Number) id).longValue()));
    }

    /**
     * 会话分支：把原会话的消息（全部，或 id <= upToMessageId 的部分）复制到一个新会话。
     * 新会话归属当前用户与原项目，并记录分支来源，便于在历史面板里识别。
     *
     * @param userId    用户主键
     * @param sessionId 原会话主键
     * @param req       分支请求（标题、分叉点消息主键）
     * @return 新会话
     */
    @Transactional(rollbackFor = Exception.class)
    public AgentSessionResp forkSession(Long userId, Long sessionId, AgentForkReq req) {
        Map<String, Object> origin = requireSession(userId, sessionId);
        String baseTitle = String.valueOf(origin.getOrDefault("title", "新对话"));
        String title = req != null && StringUtils.hasText(req.getTitle()) ? req.getTitle().trim() : baseTitle + "（分支）";
        if (title.length() > 60) {
            title = title.substring(0, 60);
        }
        Long upTo = req == null ? null : req.getUpToMessageId();
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("userId", userId);
        row.put("projectCode", String.valueOf(origin.getOrDefault("projectCode", "")));
        row.put("title", title);
        row.put("parentSessionId", sessionId);
        row.put("forkFromMessageId", upTo);
        chatMapper.insertSession(row);
        Long newId = ((Number) row.get("id")).longValue();
        chatMapper.copyMessagesForFork(sessionId, newId, upTo);
        return toSessionResp(chatMapper.selectSession(newId));
    }

    /**
     * 重命名会话。
     *
     * @param userId    用户主键
     * @param sessionId 会话主键
     * @param title     新标题
     * @return 更新后的会话
     */
    public AgentSessionResp renameSession(Long userId, Long sessionId, String title) {
        requireSession(userId, sessionId);
        String t = StringUtils.hasText(title) ? title.trim() : "新对话";
        if (t.length() > 60) {
            t = t.substring(0, 60);
        }
        chatMapper.updateSessionTitle(sessionId, userId, t);
        return toSessionResp(chatMapper.selectSession(sessionId));
    }

    /**
     * 删除会话及其消息。
     *
     * @param userId    用户主键
     * @param sessionId 会话主键
     */
    @Transactional(rollbackFor = Exception.class)
    public void deleteSession(Long userId, Long sessionId) {
        requireSession(userId, sessionId);
        chatMapper.deleteMessagesBySession(sessionId);
        chatMapper.deleteSession(sessionId, userId);
    }

    /**
     * 删除当前用户在某项目下的全部会话与消息（删除项目时清理）。
     *
     * @param userId      用户主键
     * @param projectCode 项目编码
     * @return 删除的会话数
     */
    @Transactional(rollbackFor = Exception.class)
    public int deleteSessionsByProject(Long userId, String projectCode) {
        String code = projectCode == null ? "" : projectCode.trim();
        chatMapper.deleteMessagesByProject(userId, code);
        return chatMapper.deleteSessionsByProject(userId, code);
    }

    // ==================== 消息 ====================

    /**
     * 会话消息列表（校验归属）。
     *
     * @param userId    用户主键
     * @param sessionId 会话主键
     * @return 消息列表
     */
    public List<AgentMessageResp> listMessages(Long userId, Long sessionId) {
        requireSession(userId, sessionId);
        List<Map<String, Object>> rows = chatMapper.listMessages(sessionId);
        List<AgentMessageResp> out = new ArrayList<>();
        if (rows == null) {
            return out;
        }
        for (Map<String, Object> row : rows) {
            out.add(toMessageResp(row));
        }
        return out;
    }

    /**
     * 保存一条消息（提问、回答、停止/异常时的部分回答都会落库）。
     *
     * @param userId    用户主键
     * @param sessionId 会话主键
     * @param req       消息内容
     * @return 保存后的消息
     */
    @Transactional(rollbackFor = Exception.class)
    public AgentMessageResp saveMessage(Long userId, Long sessionId, AgentMessageReq req) {
        requireSession(userId, sessionId);
        String role = "assistant".equalsIgnoreCase(req.getRole()) ? "assistant" : "user";
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("sessionId", sessionId);
        row.put("userId", userId);
        row.put("role", role);
        row.put("content", req.getContent() == null ? "" : req.getContent());
        row.put("steps", toJson(req.getSteps()));
        row.put("links", toJson(req.getLinks()));
        row.put("citations", toJson(req.getCitations()));
        row.put("sourceRefs", toJson(req.getSourceRefs()));
        row.put("attachments", toJson(req.getAttachments()));
        row.put("suggestions", toJson(req.getSuggestions()));
        row.put("usage", toJson(req.getUsage()));
        row.put("error", req.getError());
        chatMapper.insertMessage(row);
        chatMapper.touchSession(sessionId);
        Object id = row.get("id");
        AgentMessageResp resp = new AgentMessageResp();
        resp.setId(((Number) id).longValue());
        resp.setSessionId(sessionId);
        resp.setRole(role);
        resp.setContent(req.getContent() == null ? "" : req.getContent());
        resp.setSteps(req.getSteps());
        resp.setLinks(req.getLinks());
        resp.setCitations(req.getCitations());
        resp.setSourceRefs(req.getSourceRefs());
        resp.setAttachments(req.getAttachments());
        resp.setSuggestions(req.getSuggestions());
        resp.setUsage(req.getUsage());
        resp.setError(req.getError());
        resp.setCreatedAt(System.currentTimeMillis());
        return resp;
    }

    // ==================== 用量统计 ====================

    /**
     * 用量统计（按时间范围聚合）：总量、按模型、按项目、按天、最近调用记录。
     *
     * @param days 统计最近多少天（0 或负数表示全部）
     * @return 统计结果
     */
    public AgentUsageStatsResp usageStats(int days) {
        int d = Math.max(0, Math.min(days, 3650));
        Timestamp since = d > 0 ? Timestamp.valueOf(LocalDateTime.now().minusDays(d)) : null;
        AgentUsageStatsResp resp = new AgentUsageStatsResp();
        resp.setDays(d);

        Map<String, Object> total = chatMapper.usageSummary(since);
        if (total != null) {
            AgentUsageStatsResp.Summary s = resp.getTotal();
            s.setRequests(toLong(total.get("requests")));
            s.setSuccessCount(toLong(total.get("successCount")));
            s.setFailedCount(toLong(total.get("failedCount")));
            s.setPromptTokens(toLong(total.get("promptTokens")));
            s.setCompletionTokens(toLong(total.get("completionTokens")));
            s.setTotalTokens(toLong(total.get("totalTokens")));
            s.setAvgDurationMs(toLong(total.get("avgDurationMs")));
        }

        List<Map<String, Object>> modelRows = chatMapper.usageByModel(since);
        if (modelRows != null) {
            for (Map<String, Object> row : modelRows) {
                AgentUsageStatsResp.ModelRow m = new AgentUsageStatsResp.ModelRow();
                m.setModelId(row.get("modelId") == null ? null : toLong(row.get("modelId")));
                m.setModel(toStr(row.get("model")));
                m.setProvider(toStr(row.get("provider")));
                m.setRequests(toLong(row.get("requests")));
                m.setFailedCount(toLong(row.get("failedCount")));
                m.setPromptTokens(toLong(row.get("promptTokens")));
                m.setCompletionTokens(toLong(row.get("completionTokens")));
                m.setTotalTokens(toLong(row.get("totalTokens")));
                m.setAvgDurationMs(toLong(row.get("avgDurationMs")));
                resp.getByModel().add(m);
            }
        }

        List<Map<String, Object>> projectRows = chatMapper.usageByProject(since);
        if (projectRows != null) {
            for (Map<String, Object> row : projectRows) {
                AgentUsageStatsResp.ProjectRow p = new AgentUsageStatsResp.ProjectRow();
                p.setProjectCode(toStr(row.get("projectCode")));
                p.setRequests(toLong(row.get("requests")));
                p.setFailedCount(toLong(row.get("failedCount")));
                p.setPromptTokens(toLong(row.get("promptTokens")));
                p.setCompletionTokens(toLong(row.get("completionTokens")));
                p.setTotalTokens(toLong(row.get("totalTokens")));
                resp.getByProject().add(p);
            }
        }

        List<Map<String, Object>> dailyRows = chatMapper.usageDaily(since);
        if (dailyRows != null) {
            for (Map<String, Object> row : dailyRows) {
                AgentUsageStatsResp.DailyRow dr = new AgentUsageStatsResp.DailyRow();
                dr.setDay(toStr(row.get("day")));
                dr.setRequests(toLong(row.get("requests")));
                dr.setFailedCount(toLong(row.get("failedCount")));
                dr.setTotalTokens(toLong(row.get("totalTokens")));
                resp.getDaily().add(dr);
            }
        }

        List<Map<String, Object>> recentRows = chatMapper.usageRecent(since, 20);
        if (recentRows != null) {
            for (Map<String, Object> row : recentRows) {
                AgentUsageStatsResp.RecentRow r = new AgentUsageStatsResp.RecentRow();
                r.setId(row.get("id") == null ? null : toLong(row.get("id")));
                r.setCreateTime(toStr(row.get("createTime")));
                r.setUserName(toStr(row.get("userName")));
                r.setProjectCode(toStr(row.get("projectCode")));
                r.setModel(toStr(row.get("model")));
                r.setProvider(toStr(row.get("provider")));
                r.setPromptTokens(toLong(row.get("promptTokens")));
                r.setCompletionTokens(toLong(row.get("completionTokens")));
                r.setTotalTokens(toLong(row.get("totalTokens")));
                r.setDurationMs(toLong(row.get("durationMs")));
                r.setSuccess(row.get("success") == null ? null : Boolean.valueOf(String.valueOf(row.get("success"))));
                r.setErrorMessage(row.get("errorMessage") == null ? null : String.valueOf(row.get("errorMessage")));
                resp.getRecent().add(r);
            }
        }
        return resp;
    }

    // ==================== 模型代理 ====================

    /**
     * 解析本次对话使用的模型（含熔断回退）。
     *
     * @param modelId 前端选择的模型主键
     * @return 生效模型
     */
    public AgentModelService.ResolvedModel resolveChatModel(Long modelId) {
        return modelService.resolveForChat(modelId);
    }

    /**
     * 把上游模型的 SSE 流原样透传给前端，同时统计 token 用量并落库。
     *
     * @param cfg    生效模型
     * @param req    对话请求
     * @param out    响应输出流
     * @param userId 发起用户主键
     * @param role   发起用户角色（用于按工具权限注册表过滤 tools，服务端兜底）
     */
    public void proxyStream(AgentModelService.ResolvedModel cfg, AgentChatStreamReq req,
                            OutputStream out, Long userId, String role) {
        long startAt = System.currentTimeMillis();
        String endpoint = AgentModelService.chatEndpoint(cfg.baseUrl());
        String projectCode = normalizeProjectCode(req.getProjectCode());
        boolean includeUsage = true;
        for (int attempt = 0; attempt < 2; attempt++) {
            try {
                String payload = buildUpstreamBody(cfg, req, includeUsage, role);
                HttpRequest request = HttpRequest.newBuilder(URI.create(endpoint))
                        .header("Content-Type", "application/json")
                        .header("Authorization", "Bearer " + cfg.apiKey())
                        .header("Accept", "text/event-stream")
                        .POST(HttpRequest.BodyPublishers.ofString(payload, StandardCharsets.UTF_8))
                        .build();
                CompletableFuture<HttpResponse<InputStream>> future =
                        HTTP_CLIENT.sendAsync(request, HttpResponse.BodyHandlers.ofInputStream());
                HttpResponse<InputStream> resp;
                try {
                    resp = future.get(FIRST_BYTE_TIMEOUT_SECONDS, TimeUnit.SECONDS);
                } catch (TimeoutException te) {
                    future.cancel(true);
                    circuitBreaker.failure(cfg.id());
                    long dur = System.currentTimeMillis() - startAt;
                    recordUsage(userId, cfg, projectCode, 0, 0, 0, dur, false, "上游响应超时");
                    writeSseError(out, 504, "模型服务响应超时（" + FIRST_BYTE_TIMEOUT_SECONDS + " 秒内无响应），请稍后重试或切换模型");
                    return;
                } catch (Exception e) {
                    Throwable root = e.getCause() == null ? e : e.getCause();
                    circuitBreaker.failure(cfg.id());
                    long dur = System.currentTimeMillis() - startAt;
                    recordUsage(userId, cfg, projectCode, 0, 0, 0, dur, false, "连接失败：" + root.getMessage());
                    writeSseError(out, 502, "模型服务连接失败：" + (root.getMessage() == null ? "网络不可达" : root.getMessage()));
                    return;
                }
                int status = resp.statusCode();
                if (status >= 400) {
                    String errBody = readAll(resp.body());
                    if (status == 400 && includeUsage && errBody.contains("stream_options")) {
                        // 部分兼容网关不认识 stream_options，去掉后重试一次
                        includeUsage = false;
                        continue;
                    }
                    circuitBreaker.failure(cfg.id());
                    long dur = System.currentTimeMillis() - startAt;
                    recordUsage(userId, cfg, projectCode, 0, 0, 0, dur, false, "上游返回 " + status);
                    int code = (status == 401 || status == 403 || status == 404 || status == 429) ? status : 502;
                    writeSseError(out, code, AgentModelService.describeHttpError(status, errBody));
                    return;
                }
                circuitBreaker.success(cfg.id());
                String tail = pipeAndCollect(resp.body(), out);
                int[] tokens = parseUsage(tail);
                long dur = System.currentTimeMillis() - startAt;
                recordUsage(userId, cfg, projectCode, tokens[0], tokens[1], tokens[2], dur, true, null);
                return;
            } catch (Exception e) {
                log.error("代理模型流式请求异常：{}", e.getMessage());
                long dur = System.currentTimeMillis() - startAt;
                recordUsage(userId, cfg, projectCode, 0, 0, 0, dur, false, "代理异常：" + e.getMessage());
                writeSseError(out, 500, "模型请求异常：" + (e.getMessage() == null ? "未知错误" : e.getMessage()));
                return;
            }
        }
    }

    /**
     * 构造发往上游的请求体（tools 按角色权限注册表再过滤一次，未知或无权限的工具不会发给模型）。
     */
    private String buildUpstreamBody(AgentModelService.ResolvedModel cfg, AgentChatStreamReq req,
                                     boolean includeUsage, String role) throws Exception {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("model", cfg.model());
        body.put("messages", req.getMessages() == null ? List.of() : req.getMessages());
        List<Map<String, Object>> allowedTools = toolPermissionService.filterTools(req.getTools(), role);
        if (!allowedTools.isEmpty()) {
            body.put("tools", allowedTools);
            body.put("tool_choice", StringUtils.hasText(req.getToolChoice()) ? req.getToolChoice() : "auto");
        }
        body.put("temperature", req.getTemperature() == null ? 0.2 : req.getTemperature());
        body.put("stream", true);
        if (includeUsage) {
            body.put("stream_options", Map.of("include_usage", true));
        }
        return objectMapper.writeValueAsString(body);
    }

    /**
     * 透传上游流并收集尾部文本（用于解析 usage）。
     */
    private String pipeAndCollect(InputStream in, OutputStream out) {
        StringBuilder tail = new StringBuilder();
        try (InputStream input = in) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = input.read(buf)) >= 0) {
                try {
                    out.write(buf, 0, n);
                    out.flush();
                } catch (IOException writeErr) {
                    // 客户端主动停止：停止透传，但保留已收集内容用于统计
                    log.debug("客户端已断开，停止透传：{}", writeErr.getMessage());
                    break;
                }
                tail.append(new String(buf, 0, n, StandardCharsets.UTF_8));
                if (tail.length() > TAIL_LIMIT) {
                    tail.delete(0, tail.length() - TAIL_LIMIT);
                }
            }
        } catch (IOException readErr) {
            log.warn("读取上游流中断：{}", readErr.getMessage());
        }
        return tail.toString();
    }

    /**
     * 从流尾部文本解析 token 用量（取最后一次出现的 usage 字段）。
     */
    private int[] parseUsage(String tail) {
        int prompt = lastInt(tail, PROMPT_TOKENS);
        int completion = lastInt(tail, COMPLETION_TOKENS);
        int total = lastInt(tail, TOTAL_TOKENS);
        if (total <= 0) {
            total = prompt + completion;
        }
        return new int[]{prompt, completion, total};
    }

    private int lastInt(String text, Pattern pattern) {
        if (text == null || text.isEmpty()) {
            return 0;
        }
        Matcher m = pattern.matcher(text);
        int value = 0;
        while (m.find()) {
            try {
                value = Integer.parseInt(m.group(1));
            } catch (NumberFormatException ignore) {
                // 忽略非法数字
            }
        }
        return value;
    }

    /**
     * 往 SSE 流写一条错误事件（前端解析 data 行里的 error 字段）。
     */
    private void writeSseError(OutputStream out, int status, String message) {
        try {
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("message", message);
            err.put("status", status);
            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("error", err);
            String line = "data: " + objectMapper.writeValueAsString(payload) + "\n\n";
            out.write(line.getBytes(StandardCharsets.UTF_8));
            out.flush();
        } catch (Exception e) {
            log.debug("写入 SSE 错误事件失败（客户端可能已断开）：{}", e.getMessage());
        }
    }

    /**
     * 记录一次模型调用用量（失败不影响主流程）。
     */
    private void recordUsage(Long userId, AgentModelService.ResolvedModel cfg, String projectCode,
                             int promptTokens, int completionTokens, int totalTokens, long durationMs,
                             boolean success, String errorMessage) {
        try {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("userId", userId);
            row.put("modelId", cfg.id());
            row.put("model", cfg.model());
            row.put("provider", cfg.provider());
            row.put("projectCode", projectCode);
            row.put("promptTokens", promptTokens);
            row.put("completionTokens", completionTokens);
            row.put("totalTokens", totalTokens);
            row.put("durationMs", durationMs);
            row.put("success", success);
            row.put("errorMessage", errorMessage);
            chatMapper.insertUsage(row);
        } catch (Exception e) {
            log.warn("记录模型用量失败：{}", e.getMessage());
        }
    }

    private String readAll(InputStream in) {
        try (InputStream input = in) {
            return new String(input.readAllBytes(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            return "";
        }
    }

    // ==================== 内部工具 ====================

    private String normalizeProjectCode(String code) {
        String c = code == null ? "" : code.trim();
        return c.length() > 64 ? c.substring(0, 64) : c;
    }

    private static long toLong(Object v) {
        if (v == null) {
            return 0L;
        }
        if (v instanceof Number n) {
            return n.longValue();
        }
        try {
            return Long.parseLong(String.valueOf(v).trim());
        } catch (NumberFormatException e) {
            return 0L;
        }
    }

    private static String toStr(Object v) {
        return v == null ? "" : String.valueOf(v);
    }

    private Map<String, Object> requireSession(Long userId, Long sessionId) {
        Map<String, Object> session = chatMapper.selectSession(sessionId);
        if (session == null || userId == null
                || ((Number) session.get("userId")).longValue() != userId) {
            throw new BusinessException(ResultCode.FORBIDDEN.getCode(), "无权访问该会话或会话不存在");
        }
        return session;
    }

    private String toJson(Object value) {
        if (value == null) {
            return null;
        }
        try {
            return objectMapper.writeValueAsString(value);
        } catch (Exception e) {
            return null;
        }
    }

    private Object fromJson(String text, boolean list) {
        if (!StringUtils.hasText(text)) {
            return null;
        }
        try {
            return list ? objectMapper.readValue(text, List.class) : objectMapper.readValue(text, Map.class);
        } catch (Exception e) {
            return null;
        }
    }

    private List<AgentSessionResp> toSessionRespList(List<Map<String, Object>> rows) {
        List<AgentSessionResp> out = new ArrayList<>();
        if (rows == null) {
            return out;
        }
        for (Map<String, Object> row : rows) {
            out.add(toSessionResp(row));
        }
        return out;
    }

    private AgentSessionResp toSessionResp(Map<String, Object> row) {
        if (row == null) {
            return null;
        }
        AgentSessionResp resp = new AgentSessionResp();
        resp.setId(((Number) row.get("id")).longValue());
        resp.setProjectCode(String.valueOf(row.getOrDefault("projectCode", "")));
        resp.setTitle(String.valueOf(row.getOrDefault("title", "新对话")));
        resp.setCreateTime(row.get("createTime") == null ? null : String.valueOf(row.get("createTime")));
        resp.setUpdateTime(row.get("updateTime") == null ? null : String.valueOf(row.get("updateTime")));
        resp.setParentSessionId(row.get("parentSessionId") == null ? null : ((Number) row.get("parentSessionId")).longValue());
        resp.setForkFromMessageId(row.get("forkFromMessageId") == null ? null : ((Number) row.get("forkFromMessageId")).longValue());
        return resp;
    }

    @SuppressWarnings("unchecked")
    private AgentMessageResp toMessageResp(Map<String, Object> row) {
        AgentMessageResp resp = new AgentMessageResp();
        resp.setId(((Number) row.get("id")).longValue());
        resp.setSessionId(((Number) row.get("sessionId")).longValue());
        resp.setRole(String.valueOf(row.getOrDefault("role", "user")));
        resp.setContent(String.valueOf(row.getOrDefault("content", "")));
        resp.setSteps((List<Map<String, Object>>) fromJson(row.get("steps") == null ? null : String.valueOf(row.get("steps")), true));
        resp.setLinks((List<Map<String, Object>>) fromJson(row.get("links") == null ? null : String.valueOf(row.get("links")), true));
        resp.setCitations((List<Map<String, Object>>) fromJson(row.get("citations") == null ? null : String.valueOf(row.get("citations")), true));
        resp.setSourceRefs((List<Map<String, Object>>) fromJson(row.get("sourceRefs") == null ? null : String.valueOf(row.get("sourceRefs")), true));
        resp.setAttachments((List<Map<String, Object>>) fromJson(row.get("attachments") == null ? null : String.valueOf(row.get("attachments")), true));
        resp.setSuggestions((List<String>) fromJson(row.get("suggestions") == null ? null : String.valueOf(row.get("suggestions")), true));
        resp.setUsage((Map<String, Object>) fromJson(row.get("usage") == null ? null : String.valueOf(row.get("usage")), false));
        resp.setError(row.get("error") == null ? null : String.valueOf(row.get("error")));
        resp.setCreatedAt(row.get("createdAt") == null ? null : ((Number) row.get("createdAt")).longValue());
        return resp;
    }
}
