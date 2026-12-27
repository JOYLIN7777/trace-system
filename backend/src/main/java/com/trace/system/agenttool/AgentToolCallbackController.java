package com.trace.system.agenttool;

import com.fasterxml.jackson.databind.JsonNode;
import com.trace.system.agenttool.AgentToolCallbackVerifier.Failure;
import com.trace.system.agenttool.AgentToolCallbackVerifier.VerificationResult;
import com.trace.system.agenttool.AgentToolUserResolver.Caller;
import com.trace.system.service.ToolPermissionRegistry;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 通用Agent平台业务工具回调端点。
 * <p>
 * 不走站内登录拦截器：路径在 /agent-tools 下，AuthWebConfig 只拦截 /api/**。
 * 调用方身份由平台HMAC签名证明；用户身份取 context.userId 或 X-User-Token，并按 sys_user 校验后做角色权限控制。
 * 返回HTTP 200 + 纯JSON结果（不再包 Result 外壳），平台会把响应体原样作为工具结果交给模型。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Slf4j
@RestController
@RequestMapping("/agent-tools")
@RequiredArgsConstructor
@Tag(name = "通用Agent业务工具回调", description = "供通用Agent平台按工具名回调的业务工具（只读查询与受控写入，写入仅管理员角色）")
public class AgentToolCallbackController {

    private final AgentToolCallbackVerifier verifier;
    private final AgentToolUserResolver userResolver;
    private final TraceAgentTools traceAgentTools;

    /**
     * 平台回调入口。
     */
    @PostMapping("/{toolName}")
    @Operation(summary = "通用Agent平台业务工具回调")
    public ResponseEntity<Map<String, Object>> invoke(
            @PathVariable("toolName") String toolName,
            @RequestHeader(value = "X-Agent-Timestamp", required = false) String timestamp,
            @RequestHeader(value = "X-Agent-Nonce", required = false) String nonce,
            @RequestHeader(value = "X-Agent-Signature", required = false) String signature,
            @RequestHeader(value = "X-User-Token", required = false) String userToken,
            @RequestBody(required = false) byte[] rawBody) {
        VerificationResult verified = verifier.parseAndVerify(timestamp, nonce, signature,
                rawBody == null ? new byte[0] : rawBody);
        if (!verified.ok()) {
            log.warn("Agent工具回调验签失败：tool={} reason={}", toolName, verified.failure());
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(errorBody(toolName, "回调验签失败：" + describe(verified.failure())));
        }

        JsonNode body = verified.body();
        JsonNode context = body.path("context");
        Caller caller = userResolver.resolve(context, userToken);
        if (caller == null) {
            log.warn("Agent工具回调用户无效或已停用：tool={} userId={}", toolName, context.path("userId").asText(""));
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(errorBody(toolName, "用户不存在或已停用"));
        }

        if (!traceAgentTools.supports(toolName)) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(errorBody(toolName, "不支持的工具"));
        }
        ToolPermissionRegistry.ToolPermission permission = traceAgentTools.permissionOf(toolName);
        if (!traceAgentTools.allowedFor(permission, caller)) {
            log.warn("Agent工具回调越权：tool={} userId={} role={}", toolName, caller.userId(), caller.role());
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(errorBody(toolName, "当前角色无权调用该工具"));
        }

        try {
            Map<String, Object> result = traceAgentTools.execute(toolName, body.path("arguments"), caller, context);
            log.info("Agent工具回调成功：tool={} userId={} runId={} toolCallId={}",
                    toolName, caller.userId(), context.path("runId").asText(""), context.path("toolCallId").asText(""));
            return ResponseEntity.ok(result);
        } catch (Exception e) {
            log.warn("Agent工具回调执行失败：tool={} userId={} error={}", toolName, caller.userId(), e.toString(), e);
            return ResponseEntity.badRequest().body(errorBody(toolName, e.getMessage() == null ? "执行失败" : e.getMessage()));
        }
    }

    private static String describe(Failure failure) {
        if (failure == null) {
            return "unknown";
        }
        return switch (failure) {
            case NOT_CONFIGURED -> "服务端未配置回调密钥";
            case MISSING_HEADERS -> "缺少签名请求头";
            case TIMESTAMP_OUT_OF_WINDOW -> "时间戳无效或已过期";
            case BAD_SIGNATURE -> "签名不匹配";
            case REPLAYED_NONCE -> "重复请求";
            case BAD_BODY -> "请求体格式错误";
        };
    }

    private static Map<String, Object> errorBody(String toolName, String message) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("tool", toolName == null ? "" : toolName);
        body.put("error", message == null ? "" : message);
        return body;
    }
}
