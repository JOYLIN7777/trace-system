package com.trace.system.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.common.ResultCode;
import com.trace.system.config.EmbeddingProperties;
import com.trace.system.dto.rag.EmbeddingConfigReq;
import com.trace.system.exception.BusinessException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 向量模型（Embedding）调用服务。
 * <p>
 * 走 OpenAI 兼容的 /embeddings 协议（DashScope 兼容模式 / OpenAI / 混元 / 自定义网关均可），
 * 默认配置来自 application.yml 的 trace.rag.embedding（环境变量 EMBEDDING_*），
 * 请求里携带 embedding 时优先使用请求级配置。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class EmbeddingService {

    /**
     * 数据库向量列固定维度（vector(1024)）。
     */
    public static final int FIXED_DIMENSIONS = 1024;

    /**
     * 单次请求最多提交的文本条数（兼容 DashScope text-embedding-v3 的批量上限 10）。
     */
    private static final int BATCH_SIZE = 10;

    /**
     * 单条文本最大字符数（超出截断，避免超长接口/变更正文撑爆向量输入）。
     */
    private static final int MAX_INPUT_CHARS = 2000;

    /**
     * 复用的 HTTP 客户端（RestClient 线程安全）：避免每次批量调用都新建请求工厂与连接，
     * 让底层 HttpURLConnection 的 keep-alive 连接池生效，显著降低批量向量化的耗时。
     */
    private static final RestClient EMBEDDING_CLIENT = buildEmbeddingClient();

    private static RestClient buildEmbeddingClient() {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(15000);
        factory.setReadTimeout(90000);
        return RestClient.builder().requestFactory(factory).build();
    }

    private final EmbeddingProperties properties;
    private final ObjectMapper objectMapper;
    private final AgentModelService agentModelService;

    /**
     * 解析生效的向量模型配置（请求级覆盖 > 服务端默认），未配置 API Key 时抛出业务异常。
     *
     * @param override 请求级配置，可为空
     * @return 生效配置
     */
    public ResolvedConfig resolve(EmbeddingConfigReq override) {
        String apiKey = firstNonBlank(override != null ? override.getApiKey() : null, properties.getApiKey());
        String baseUrl = override != null ? override.getBaseUrl() : null;
        String model = override != null ? override.getModel() : null;
        // 请求与服务端环境变量都没配 Key 时，回退复用智能体模型配置里的 Key（非 deepseek 服务商）
        if (!StringUtils.hasText(apiKey)) {
            AgentModelService.ResolvedModel fallback = agentModelService.fallbackForEmbedding();
            if (fallback != null) {
                apiKey = fallback.apiKey();
                if (!StringUtils.hasText(baseUrl)) {
                    baseUrl = AgentModelService.embeddingBaseUrl(fallback.provider(), fallback.baseUrl());
                }
                if (!StringUtils.hasText(model)) {
                    model = AgentModelService.embeddingModel(fallback.provider());
                }
            }
        }
        baseUrl = firstNonBlank(baseUrl, properties.getBaseUrl());
        model = firstNonBlank(model, properties.getModel());
        Integer dim = override != null && override.getDimensions() != null && override.getDimensions() > 0
                ? override.getDimensions()
                : properties.getDimensions();
        if (!StringUtils.hasText(apiKey)) {
            throw new BusinessException(
                    ResultCode.RAG_NOT_CONFIGURED.getCode(),
                    "未配置向量模型（Embedding）的 API Key：请在智能体设置的「向量检索」里填写，或在 .env / docker-compose 中配置 EMBEDDING_API_KEY");
        }
        if (!StringUtils.hasText(baseUrl)) {
            baseUrl = "https://dashscope.aliyuncs.com/compatible-mode/v1";
        }
        if (!StringUtils.hasText(model)) {
            model = "text-embedding-v3";
        }
        if (dim == null || dim <= 0) {
            dim = FIXED_DIMENSIONS;
        }
        if (dim != FIXED_DIMENSIONS) {
            throw new BusinessException(
                    ResultCode.RAG_NOT_CONFIGURED.getCode(),
                    "向量维度只支持 1024（数据库列 vector(1024)），当前配置为 " + dim);
        }
        return new ResolvedConfig(apiKey.trim(), baseUrl.trim().replaceAll("/+$", ""), model.trim(), dim);
    }

    /**
     * 尝试解析配置，未配置时返回 null（用于状态查询，不抛异常）。
     *
     * @param override 请求级配置
     * @return 生效配置或 null
     */
    public ResolvedConfig tryResolve(EmbeddingConfigReq override) {
        try {
            return resolve(override);
        } catch (BusinessException e) {
            return null;
        }
    }

    /**
     * 批量向量化文本。
     *
     * @param inputs   文本列表
     * @param override 请求级配置
     * @return 与 inputs 一一对应的向量
     */
    public List<float[]> embed(List<String> inputs, EmbeddingConfigReq override) {
        ResolvedConfig cfg = resolve(override);
        if (inputs == null || inputs.isEmpty()) {
            return new ArrayList<>();
        }
        List<float[]> out = new ArrayList<>(inputs.size());
        for (int start = 0; start < inputs.size(); start += BATCH_SIZE) {
            List<String> batch = inputs.subList(start, Math.min(inputs.size(), start + BATCH_SIZE));
            List<String> safe = new ArrayList<>(batch.size());
            for (String s : batch) {
                String t = s == null ? "" : s.trim();
                if (t.isEmpty()) {
                    t = "（空）";
                }
                if (t.length() > MAX_INPUT_CHARS) {
                    t = t.substring(0, MAX_INPUT_CHARS);
                }
                safe.add(t);
            }
            out.addAll(callOnce(cfg, safe));
        }
        return out;
    }

    private List<float[]> callOnce(ResolvedConfig cfg, List<String> inputs) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("model", cfg.model());
        body.put("input", inputs);
        body.put("dimensions", cfg.dimensions());
        body.put("encoding_format", "float");

        String raw;
        try {
            raw = EMBEDDING_CLIENT.post()
                    .uri(cfg.baseUrl() + "/embeddings")
                    .header("Authorization", "Bearer " + cfg.apiKey())
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(body)
                    .retrieve()
                    .body(String.class);
        } catch (RestClientResponseException e) {
            String respBody = e.getResponseBodyAsString();
            log.warn("向量模型调用失败：status={}, body={}", e.getStatusCode().value(), abbreviate(respBody, 500));
            throw new BusinessException(
                    ResultCode.RAG_CALL_FAILED.getCode(),
                    "向量模型调用失败（HTTP " + e.getStatusCode().value() + "）：" + abbreviate(respBody, 300));
        } catch (Exception e) {
            log.warn("向量模型调用异常", e);
            throw new BusinessException(ResultCode.RAG_CALL_FAILED.getCode(), "向量模型调用失败：" + e.getMessage());
        }

        try {
            JsonNode root = objectMapper.readTree(raw == null ? "{}" : raw);
            JsonNode data = root.path("data");
            if (!data.isArray() || data.isEmpty()) {
                throw new BusinessException(
                        ResultCode.RAG_CALL_FAILED.getCode(),
                        "向量模型返回为空：" + abbreviate(raw, 200));
            }
            List<IndexedVector> list = new ArrayList<>();
            for (int i = 0; i < data.size(); i++) {
                JsonNode item = data.get(i);
                JsonNode emb = item.path("embedding");
                int idx = item.has("index") ? item.path("index").asInt(i) : i;
                if (!emb.isArray()) {
                    continue;
                }
                float[] vec = new float[emb.size()];
                for (int j = 0; j < emb.size(); j++) {
                    vec[j] = (float) emb.get(j).asDouble();
                }
                list.add(new IndexedVector(idx, vec));
            }
            list.sort(Comparator.comparingInt(IndexedVector::index));
            if (list.size() != inputs.size()) {
                throw new BusinessException(
                        ResultCode.RAG_CALL_FAILED.getCode(),
                        "向量模型返回条数不匹配：期望 " + inputs.size() + " 条，实际 " + list.size() + " 条");
            }
            List<float[]> out = new ArrayList<>(list.size());
            for (IndexedVector iv : list) {
                if (iv.vector().length != cfg.dimensions()) {
                    throw new BusinessException(
                            ResultCode.RAG_CALL_FAILED.getCode(),
                            "向量维度不匹配：期望 " + cfg.dimensions() + "，模型返回 " + iv.vector().length
                                    + "。请确认模型支持 dimensions 参数（如 text-embedding-v3 / text-embedding-3-small）");
                }
                out.add(iv.vector());
            }
            return out;
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(ResultCode.RAG_CALL_FAILED.getCode(), "解析向量模型响应失败：" + e.getMessage());
        }
    }

    private static String firstNonBlank(String a, String b) {
        if (a != null && !a.isBlank()) {
            return a;
        }
        return b;
    }

    private static String abbreviate(String s, int max) {
        if (s == null) {
            return "";
        }
        return s.length() <= max ? s : s.substring(0, max) + "...";
    }

    /**
     * 生效的向量模型配置。
     *
     * @param apiKey     API Key
     * @param baseUrl    OpenAI 兼容 Base URL
     * @param model      模型名称
     * @param dimensions 向量维度
     */
    public record ResolvedConfig(String apiKey, String baseUrl, String model, int dimensions) {
    }

    private record IndexedVector(int index, float[] vector) {
    }
}
