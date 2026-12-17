package com.trace.system.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.common.ResultCode;
import com.trace.system.dto.agent.AgentModelReq;
import com.trace.system.dto.agent.AgentModelResp;
import com.trace.system.dto.agent.AgentModelTestReq;
import com.trace.system.exception.BusinessException;
import com.trace.system.mapper.AgentModelConfigMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 智能体模型配置服务：管理员维护模型（服务商 / Base URL / 模型 / API Key），
 * API Key 加密落库且不下发前端，对话请求由后端统一代理调用上游模型服务商。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class AgentModelService {

    /** 各服务商默认 Base URL（OpenAI 兼容地址） */
    private static final Map<String, String> DEFAULT_BASE_URLS = Map.of(
            "deepseek", "https://api.deepseek.com/v1",
            "dashscope", "https://dashscope.aliyuncs.com/compatible-mode/v1",
            "hunyuan", "https://api.hunyuan.cloud.tencent.com/v1",
            "openai", "https://api.openai.com/v1");

    /** 各服务商默认 Embedding Base URL（复用模型 Key 做向量检索时使用） */
    private static final Map<String, String> DEFAULT_EMBEDDING_BASE_URLS = Map.of(
            "dashscope", "https://dashscope.aliyuncs.com/compatible-mode/v1",
            "hunyuan", "https://api.hunyuan.cloud.tencent.com/v1",
            "openai", "https://api.openai.com/v1");

    /** 各服务商默认 Embedding 模型 */
    private static final Map<String, String> DEFAULT_EMBEDDING_MODELS = Map.of(
            "dashscope", "text-embedding-v3",
            "hunyuan", "hunyuan-embedding",
            "openai", "text-embedding-3-small");

    private final AgentModelConfigMapper modelConfigMapper;
    private final SecretCipher secretCipher;
    private final ObjectMapper objectMapper;
    private final AgentCircuitBreaker circuitBreaker;

    /**
     * 全部模型配置（不含明文 Key）。
     *
     * @return 模型列表
     */
    public List<AgentModelResp> listAll() {
        return toRespList(modelConfigMapper.listAll());
    }

    /**
     * 启用的模型配置（不含明文 Key）。
     *
     * @return 模型列表
     */
    public List<AgentModelResp> listEnabled() {
        return toRespList(modelConfigMapper.listEnabled());
    }

    /**
     * 新增模型配置。
     *
     * @param req 配置请求
     * @return 新配置
     */
    @Transactional(rollbackFor = Exception.class)
    public AgentModelResp create(AgentModelReq req) {
        String provider = normalizeProvider(req.getProvider());
        String name = StringUtils.hasText(req.getName()) ? req.getName().trim() : defaultName(provider, req.getModel());
        String baseUrl = resolveBaseUrl(provider, req.getBaseUrl());
        String model = trim(req.getModel());
        String apiKey = trim(req.getApiKey());
        if (!StringUtils.hasText(model)) {
            throw new BusinessException(ResultCode.PARAM_VALIDATE_FAILED.getCode(), "请填写模型名称");
        }
        if (!StringUtils.hasText(baseUrl)) {
            throw new BusinessException(ResultCode.PARAM_VALIDATE_FAILED.getCode(), "请填写 Base URL（自定义服务商必填）");
        }
        if (!StringUtils.hasText(apiKey)) {
            throw new BusinessException(ResultCode.PARAM_VALIDATE_FAILED.getCode(), "请填写 API Key");
        }
        boolean enabled = req.getEnabled() == null || req.getEnabled();
        boolean hasAny = !modelConfigMapper.listAll().isEmpty();
        boolean isDefault = Boolean.TRUE.equals(req.getIsDefault()) || !hasAny;
        if (isDefault) {
            modelConfigMapper.clearDefault();
        }
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("name", name);
        row.put("provider", provider);
        row.put("baseUrl", baseUrl);
        row.put("apiKey", secretCipher.encrypt(apiKey));
        row.put("model", model);
        row.put("enabled", enabled);
        row.put("isDefault", isDefault);
        modelConfigMapper.insert(row);
        Object id = row.get("id");
        return toResp(modelConfigMapper.selectById(((Number) id).longValue()));
    }

    /**
     * 编辑模型配置（apiKey 留空表示不修改原 Key）。
     *
     * @param id  模型主键
     * @param req 配置请求
     * @return 更新后的配置
     */
    @Transactional(rollbackFor = Exception.class)
    public AgentModelResp update(Long id, AgentModelReq req) {
        Map<String, Object> existing = modelConfigMapper.selectById(id);
        if (existing == null) {
            throw new BusinessException(ResultCode.DATA_NOT_FOUND.getCode(), "模型配置不存在");
        }
        String provider = normalizeProvider(req.getProvider());
        String name = StringUtils.hasText(req.getName()) ? req.getName().trim() : defaultName(provider, req.getModel());
        String baseUrl = resolveBaseUrl(provider, req.getBaseUrl());
        String model = trim(req.getModel());
        if (!StringUtils.hasText(model)) {
            throw new BusinessException(ResultCode.PARAM_VALIDATE_FAILED.getCode(), "请填写模型名称");
        }
        if (!StringUtils.hasText(baseUrl)) {
            throw new BusinessException(ResultCode.PARAM_VALIDATE_FAILED.getCode(), "请填写 Base URL（自定义服务商必填）");
        }
        String apiKey = StringUtils.hasText(req.getApiKey())
                ? secretCipher.encrypt(req.getApiKey())
                : String.valueOf(existing.getOrDefault("apiKey", ""));
        boolean enabled = req.getEnabled() == null ? Boolean.TRUE.equals(existing.get("enabled")) : req.getEnabled();
        boolean isDefault = Boolean.TRUE.equals(req.getIsDefault());
        if (isDefault) {
            modelConfigMapper.clearDefault();
        }
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("id", id);
        row.put("name", name);
        row.put("provider", provider);
        row.put("baseUrl", baseUrl);
        row.put("apiKey", apiKey);
        row.put("model", model);
        row.put("enabled", enabled);
        row.put("isDefault", isDefault);
        modelConfigMapper.update(row);
        return toResp(modelConfigMapper.selectById(id));
    }

    /**
     * 删除模型配置；若删除的是默认模型，自动把第一个启用模型设为默认。
     *
     * @param id 模型主键
     */
    @Transactional(rollbackFor = Exception.class)
    public void delete(Long id) {
        Map<String, Object> existing = modelConfigMapper.selectById(id);
        if (existing == null) {
            throw new BusinessException(ResultCode.DATA_NOT_FOUND.getCode(), "模型配置不存在");
        }
        modelConfigMapper.deleteById(id);
        List<Map<String, Object>> enabled = modelConfigMapper.listEnabled();
        boolean hasDefault = enabled.stream().anyMatch(m -> Boolean.TRUE.equals(m.get("isDefault")));
        if (!hasDefault && !enabled.isEmpty()) {
            Object firstId = enabled.get(0).get("id");
            modelConfigMapper.setDefault(((Number) firstId).longValue());
        }
    }

    /**
     * 设为默认模型。
     *
     * @param id 模型主键
     * @return 更新后的配置
     */
    @Transactional(rollbackFor = Exception.class)
    public AgentModelResp setDefault(Long id) {
        if (modelConfigMapper.selectById(id) == null) {
            throw new BusinessException(ResultCode.DATA_NOT_FOUND.getCode(), "模型配置不存在");
        }
        modelConfigMapper.clearDefault();
        modelConfigMapper.setDefault(id);
        return toResp(modelConfigMapper.selectById(id));
    }

    /**
     * 解析本次对话实际使用的模型配置：优先所选模型，熔断时自动回退到其他健康模型。
     *
     * @param modelId 前端选择的模型主键（可为空）
     * @return 生效模型（含解密后的 Key，仅在后端内存中使用）
     */
    public ResolvedModel resolveForChat(Long modelId) {
        List<Map<String, Object>> enabled = modelConfigMapper.listEnabled();
        if (enabled.isEmpty()) {
            throw new BusinessException(503, "尚未配置可用的对话模型，请联系管理员在「系统维护 → 智能体设置」中配置");
        }
        Map<String, Object> chosen = null;
        if (modelId != null) {
            Map<String, Object> wanted = enabled.stream()
                    .filter(m -> ((Number) m.get("id")).longValue() == modelId)
                    .findFirst().orElse(null);
            if (wanted == null) {
                throw new BusinessException(400, "所选模型不可用（已禁用或不存在），请重新选择");
            }
            if (!circuitBreaker.isOpen(modelId)) {
                chosen = wanted;
            } else {
                log.warn("所选模型 {} 处于熔断期，自动回退到其他健康模型", modelId);
            }
        }
        if (chosen == null) {
            chosen = enabled.stream()
                    .filter(m -> !circuitBreaker.isOpen(((Number) m.get("id")).longValue()))
                    .findFirst().orElse(null);
        }
        if (chosen == null) {
            throw new BusinessException(503, "模型服务连续失败已暂时熔断，请稍后重试或联系管理员检查模型配置");
        }
        String apiKey = secretCipher.decrypt(String.valueOf(chosen.getOrDefault("apiKey", "")));
        if (!StringUtils.hasText(apiKey)) {
            throw new BusinessException(400, "模型配置缺少 API Key（或密钥已失效），请管理员在「智能体设置」中重新填写");
        }
        return new ResolvedModel(
                ((Number) chosen.get("id")).longValue(),
                String.valueOf(chosen.getOrDefault("name", "")),
                String.valueOf(chosen.getOrDefault("provider", "custom")),
                resolveBaseUrl(String.valueOf(chosen.getOrDefault("provider", "custom")), String.valueOf(chosen.getOrDefault("baseUrl", ""))),
                String.valueOf(chosen.getOrDefault("model", "")),
                apiKey,
                secretCipher.mask(apiKey));
    }

    /**
     * 测试模型连接（已保存模型可只传 modelId，用库中 Key；未保存模型传完整配置）。
     *
     * @param req 测试请求
     * @return { ok, message }
     */
    public Map<String, Object> test(AgentModelTestReq req) {
        String provider = normalizeProvider(req.getProvider());
        String baseUrl = trim(req.getBaseUrl());
        String model = trim(req.getModel());
        String apiKey = trim(req.getApiKey());
        if (req.getModelId() != null) {
            Map<String, Object> saved = modelConfigMapper.selectById(req.getModelId());
            if (saved != null) {
                if (!StringUtils.hasText(provider)) {
                    provider = normalizeProvider(String.valueOf(saved.get("provider")));
                }
                if (!StringUtils.hasText(baseUrl)) {
                    baseUrl = resolveBaseUrl(provider, String.valueOf(saved.getOrDefault("baseUrl", "")));
                }
                if (!StringUtils.hasText(model)) {
                    model = String.valueOf(saved.getOrDefault("model", ""));
                }
                if (!StringUtils.hasText(apiKey)) {
                    apiKey = secretCipher.decrypt(String.valueOf(saved.getOrDefault("apiKey", "")));
                }
            }
        }
        baseUrl = resolveBaseUrl(provider, baseUrl);
        Map<String, Object> out = new LinkedHashMap<>();
        if (!StringUtils.hasText(baseUrl) || !StringUtils.hasText(model) || !StringUtils.hasText(apiKey)) {
            out.put("ok", false);
            out.put("message", "请填写完整的 Base URL、模型名称与 API Key 后再测试");
            return out;
        }
        try {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("model", model);
            body.put("messages", List.of(Map.of("role", "user", "content", "回复 ok 两个字母即可")));
            body.put("max_tokens", 8);
            body.put("stream", false);
            HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
            HttpRequest request = HttpRequest.newBuilder(URI.create(chatEndpoint(baseUrl)))
                    .timeout(Duration.ofSeconds(30))
                    .header("Content-Type", "application/json")
                    .header("Authorization", "Bearer " + apiKey)
                    .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body), StandardCharsets.UTF_8))
                    .build();
            HttpResponse<String> resp = client.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (resp.statusCode() >= 400) {
                out.put("ok", false);
                out.put("message", describeHttpError(resp.statusCode(), resp.body()));
                return out;
            }
            JsonNode root = objectMapper.readTree(resp.body());
            String reply = root.path("choices").path(0).path("message").path("content").asText("");
            out.put("ok", true);
            out.put("message", "连接成功，模型回复：" + (StringUtils.hasText(reply) ? reply.substring(0, Math.min(30, reply.length())) : "（空）"));
            return out;
        } catch (Exception e) {
            out.put("ok", false);
            out.put("message", "连接失败：" + (e.getMessage() == null ? "未知错误" : e.getMessage()));
            return out;
        }
    }

    /**
     * 供 EmbeddingService 回退使用的模型配置（复用模型 Key 做向量检索）。
     *
     * @return 回退配置（已解密 Key），没有则返回 null
     */
    public ResolvedModel fallbackForEmbedding() {
        Map<String, Object> row = modelConfigMapper.selectFallbackEmbedding();
        if (row == null) {
            return null;
        }
        String apiKey = secretCipher.decrypt(String.valueOf(row.getOrDefault("apiKey", "")));
        if (!StringUtils.hasText(apiKey)) {
            return null;
        }
        String provider = normalizeProvider(String.valueOf(row.get("provider")));
        String baseUrl = resolveBaseUrl(provider, String.valueOf(row.getOrDefault("baseUrl", "")));
        return new ResolvedModel(
                ((Number) row.get("id")).longValue(),
                String.valueOf(row.getOrDefault("name", "")),
                provider, baseUrl,
                String.valueOf(row.getOrDefault("model", "")),
                apiKey, secretCipher.mask(apiKey));
    }

    /**
     * 服务商对应的默认 Embedding Base URL。
     *
     * @param provider 服务商
     * @param modelBaseUrl 自定义服务商的 Base URL
     * @return Embedding Base URL
     */
    public static String embeddingBaseUrl(String provider, String modelBaseUrl) {
        if ("custom".equals(provider)) {
            return modelBaseUrl;
        }
        return DEFAULT_EMBEDDING_BASE_URLS.get(provider);
    }

    /**
     * 服务商对应的默认 Embedding 模型。
     *
     * @param provider 服务商
     * @return 模型名
     */
    public static String embeddingModel(String provider) {
        return DEFAULT_EMBEDDING_MODELS.getOrDefault(provider, "text-embedding-v3");
    }

    /**
     * 规范化服务商标识。
     *
     * @param provider 原始值
     * @return 合法标识
     */
    public static String normalizeProvider(String provider) {
        String p = provider == null ? "" : provider.trim().toLowerCase();
        if (p.isEmpty()) {
            return "custom";
        }
        return switch (p) {
            case "deepseek", "dashscope", "hunyuan", "openai", "custom" -> p;
            default -> "custom";
        };
    }

    /**
     * 解析 Base URL：为空时回退到服务商预设。
     *
     * @param provider 服务商
     * @param baseUrl  填写值
     * @return 规范化 Base URL（去掉尾部斜杠）
     */
    public static String resolveBaseUrl(String provider, String baseUrl) {
        String b = trim(baseUrl);
        if (!StringUtils.hasText(b)) {
            b = DEFAULT_BASE_URLS.getOrDefault(provider, "");
        }
        return b.replaceAll("/+$", "");
    }

    /**
     * 上游 chat/completions 地址。
     *
     * @param baseUrl Base URL
     * @return 完整地址
     */
    public static String chatEndpoint(String baseUrl) {
        String b = baseUrl == null ? "" : baseUrl.trim().replaceAll("/+$", "");
        if (b.endsWith("/chat/completions")) {
            return b;
        }
        return b + "/chat/completions";
    }

    /**
     * 常见上游 HTTP 错误转中文提示。
     *
     * @param status 状态码
     * @param body   响应体
     * @return 提示文案
     */
    public static String describeHttpError(int status, String body) {
        String snippet = body == null ? "" : body.substring(0, Math.min(300, body.length()));
        return switch (status) {
            case 401 -> "API Key 无效或已过期（401），请管理员检查密钥";
            case 403 -> "无权访问该模型（403），请检查密钥权限或模型名称";
            case 404 -> "接口地址或模型不存在（404），请检查 Base URL 与模型名";
            case 429 -> "请求过于频繁或额度不足（429），稍后再试";
            case 400 -> "请求被拒绝（400），可能是该模型不支持工具调用：" + snippet;
            default -> "模型接口返回错误（" + status + "）：" + snippet;
        };
    }

    private List<AgentModelResp> toRespList(List<Map<String, Object>> rows) {
        List<AgentModelResp> out = new ArrayList<>();
        if (rows == null) {
            return out;
        }
        for (Map<String, Object> row : rows) {
            out.add(toResp(row));
        }
        return out;
    }

    private AgentModelResp toResp(Map<String, Object> row) {
        if (row == null) {
            return null;
        }
        AgentModelResp resp = new AgentModelResp();
        resp.setId(((Number) row.get("id")).longValue());
        resp.setName(String.valueOf(row.getOrDefault("name", "")));
        resp.setProvider(String.valueOf(row.getOrDefault("provider", "custom")));
        resp.setBaseUrl(String.valueOf(row.getOrDefault("baseUrl", "")));
        resp.setModel(String.valueOf(row.getOrDefault("model", "")));
        resp.setEnabled(Boolean.TRUE.equals(row.get("enabled")));
        resp.setIsDefault(Boolean.TRUE.equals(row.get("isDefault")));
        String storedKey = String.valueOf(row.getOrDefault("apiKey", ""));
        String plain = secretCipher.decrypt(storedKey);
        resp.setHasApiKey(StringUtils.hasText(plain));
        resp.setApiKeyMasked(secretCipher.mask(plain));
        resp.setCreateTime(row.get("createTime") == null ? null : String.valueOf(row.get("createTime")));
        resp.setUpdateTime(row.get("updateTime") == null ? null : String.valueOf(row.get("updateTime")));
        return resp;
    }

    private static String defaultName(String provider, String model) {
        String m = trim(model);
        return StringUtils.hasText(m) ? m : provider + " 模型";
    }

    private static String trim(String s) {
        return s == null ? "" : s.trim();
    }

    /**
     * 解析后的可用模型（含解密 Key，仅后端内存使用，禁止序列化返回前端）。
     *
     * @param id            模型主键
     * @param name          配置名称
     * @param provider      服务商
     * @param baseUrl       Base URL
     * @param model         模型名
     * @param apiKey        明文 Key
     * @param apiKeyMasked  Key 掩码
     */
    public record ResolvedModel(Long id, String name, String provider, String baseUrl,
                                String model, String apiKey, String apiKeyMasked) {
    }
}
