package com.trace.system.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.common.Result;
import com.trace.system.dto.rag.RagSearchReq;
import com.trace.system.dto.rag.RagSearchResp;
import com.trace.system.security.InternalServiceSigner;
import com.trace.system.service.RagService;
import io.swagger.v3.oas.annotations.Operation;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * 通用Agent平台内部检索端点（上线规格）：
 * 不走用户登录令牌，改用服务间 HMAC-SHA256 签名鉴权（见 InternalServiceSigner）；
 * 复用 RagService.search 向量检索，转换为平台标准 {chunks, traceId} 响应。
 *
 * @author 追溯系统研发组
 */
@RestController
@RequestMapping("/api/internal/agent")
@RequiredArgsConstructor
public class InternalAgentRetrieveController {

    private final RagService ragService;
    private final InternalServiceSigner signer;
    private final ObjectMapper objectMapper;

    @Operation(summary = "平台内部知识检索（服务签名鉴权）")
    @PostMapping("/retrieve")
    public ResponseEntity<Map<String, Object>> retrieve(
            @RequestBody String body,
            @RequestHeader(value = "X-Service-Id", required = false) String serviceId,
            @RequestHeader(value = "X-Service-Timestamp", required = false) String timestamp,
            @RequestHeader(value = "X-Service-Nonce", required = false) String nonce,
            @RequestHeader(value = "X-Service-Sign", required = false) String sign,
            @RequestHeader(value = "X-User-Id", required = false) String userId,
            @RequestHeader(value = "X-User-Tenant", required = false) String tenantId,
            @RequestHeader(value = "X-User-Roles", required = false) String rolesCsv) {
        // 服务签名校验：覆盖身份头与原始请求体，失败直接 401（fail-closed）
        if (!signer.verify(serviceId, timestamp, nonce, userId, tenantId, rolesCsv, body, sign)) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("error", "invalid service signature"));
        }
        try {
            Map<?, ?> req = objectMapper.readValue(body, Map.class);
            RagSearchReq searchReq = new RagSearchReq();
            Object q = req.get("query");
            searchReq.setQuery(q == null ? "" : String.valueOf(q));
            Object topK = req.get("topK");
            searchReq.setTopK(topK instanceof Number n ? n.intValue() : 5);
            // 过滤条件里的 projectCode / sourceTypes 若存在则透传
            Object filters = req.get("filters");
            if (filters instanceof Map<?, ?> fm) {
                if (fm.get("projectCode") != null) searchReq.setProjectCode(String.valueOf(fm.get("projectCode")));
                if (fm.get("sourceTypes") instanceof List<?> st) {
                    searchReq.setSourceTypes(st.stream().map(String::valueOf).toList());
                }
            }
            RagSearchResp resp = ragService.search(searchReq);
            List<Map<String, Object>> chunks = resp.getHits() == null ? List.of()
                    : resp.getHits().stream().map(hit -> {
                        Map<String, Object> meta = new LinkedHashMap<>();
                        meta.put("projectCode", hit.getProjectCode());
                        meta.put("sourceType", hit.getSourceType());
                        Map<String, Object> chunk = new LinkedHashMap<>();
                        chunk.put("chunkId", hit.getSourceId());
                        chunk.put("docId", hit.getProjectCode() + ":" + hit.getSourceType());
                        chunk.put("title", hit.getTitle());
                        chunk.put("content", hit.getContent());
                        chunk.put("score", hit.getScore() == null ? 0.0 : hit.getScore());
                        chunk.put("url", hit.getRoute());
                        chunk.put("metadata", meta);
                        return chunk;
                    }).toList();
            return ResponseEntity.ok(Map.of("chunks", chunks, "traceId", UUID.randomUUID().toString()));
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("error", "retrieve failed: " + e.getMessage()));
        }
    }
}
