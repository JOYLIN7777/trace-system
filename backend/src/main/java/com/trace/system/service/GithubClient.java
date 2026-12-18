package com.trace.system.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.exception.BusinessException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;

/**
 * GitHub REST 客户端（仅使用 JDK HttpClient，无第三方依赖）。
 * <p>
 * API 地址可通过 trace.github.api-base 覆盖，便于在内网/测试环境指向镜像或 mock 服务。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class GithubClient {

    private final ObjectMapper objectMapper;

    @Value("${trace.github.api-base:https://api.github.com}")
    private String apiBase;

    @Value("${trace.github.token:}")
    private String envToken;

    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();

    /** 是否有可用 Token（配置级 Token 或服务端环境变量） */
    public boolean hasToken(String configToken) {
        return StringUtils.hasText(configToken) || StringUtils.hasText(envToken);
    }

    /** 返回脱敏后的 Token，仅用于界面提示 */
    public String mask(String configToken) {
        String raw = StringUtils.hasText(configToken) ? configToken : envToken;
        if (!StringUtils.hasText(raw)) return "";
        String s = raw.trim();
        if (s.length() <= 8) return "****";
        return s.substring(0, 3) + "****" + s.substring(s.length() - 4);
    }

    /** 提交列表（每页 100 条，按时间倒序）：repo 的斜杠必须保留为路径分隔符。
     *  使用 ETag 条件请求：内容未变时 GitHub 返回 304 且不消耗调用配额，可支持更高频轮询。 */
    public JsonNode listCommits(String repo, String branch, int page, String configToken) {
        String path = "/repos/" + encodeRepo(repo) + "/commits?sha=" + encode(branch)
                + "&per_page=100&page=" + page;
        String cacheKey = repo + "|" + branch + "|" + page;
        return getCached(path, configToken, cacheKey);
    }

    private static final class CachedResponse {
        final String etag;
        final JsonNode body;
        CachedResponse(String etag, JsonNode body) { this.etag = etag; this.body = body; }
    }

    private final java.util.concurrent.ConcurrentHashMap<String, CachedResponse> commitCache =
            new java.util.concurrent.ConcurrentHashMap<>();

    /** 带 ETag 的条件 GET：304 直接复用上次结果，不占 GitHub 速率配额 */
    private JsonNode getCached(String path, String configToken, String cacheKey) {
        CachedResponse cached = commitCache.get(cacheKey);
        String base = StringUtils.hasText(apiBase) ? apiBase.trim() : "https://api.github.com";
        String url = base.endsWith("/") ? base.substring(0, base.length() - 1) + path : base + path;
        String token = StringUtils.hasText(configToken) ? configToken.trim() : envToken.trim();
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(25))
                .header("Accept", "application/vnd.github+json")
                .header("User-Agent", "trace-system-github-sync")
                .header("X-GitHub-Api-Version", "2022-11-28")
                .header("Cache-Control", "no-cache")
                .GET();
        if (StringUtils.hasText(token)) builder.header("Authorization", "Bearer " + token);
        if (cached != null && StringUtils.hasText(cached.etag)) builder.header("If-None-Match", cached.etag);
        try {
            HttpResponse<String> res = httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() == 304 && cached != null) {
                log.info("GitHub commits {} 304 未变化（沿用缓存）", cacheKey);
                return cached.body;
            }
            if (res.statusCode() == 200) {
                JsonNode node = objectMapper.readTree(res.body());
                String etag = res.headers().firstValue("ETag").orElse("");
                String firstSha = node.isArray() && node.size() > 0 ? node.get(0).path("sha").asText("").substring(0, Math.min(7, node.get(0).path("sha").asText("").length())) : "-";
                log.info("GitHub commits {} 200 最新={} etag={}", cacheKey, firstSha, etag);
                if (StringUtils.hasText(etag)) commitCache.put(cacheKey, new CachedResponse(etag, node));
                return node;
            }
            throw httpError(res);
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            log.warn("GitHub 请求失败：{} {}", url, e.getMessage());
            throw new BusinessException(502, "GitHub 请求失败：" + e.getMessage());
        }
    }

    /** 单条提交详情（含 files[].patch，用于变更记录里的逐行 diff） */
    public JsonNode commitDetail(String repo, String sha, String configToken) {
        return get("/repos/" + encodeRepo(repo) + "/commits/" + encode(sha), configToken);
    }

    /** owner/repo 两段分别编码，避免 %2F 被 GitHub 当成普通字符导致 404 */
    private String encodeRepo(String repo) {
        String[] parts = repo.split("/", 2);
        if (parts.length != 2) return encode(repo);
        return encode(parts[0]) + "/" + encode(parts[1]);
    }

    private String encode(String value) {
        return URLEncoder.encode(value == null ? "" : value, StandardCharsets.UTF_8).replace("+", "%20");
    }

    private JsonNode get(String path, String configToken) {
        String base = StringUtils.hasText(apiBase) ? apiBase.trim() : "https://api.github.com";
        String url = base.endsWith("/") ? base.substring(0, base.length() - 1) + path : base + path;
        String token = StringUtils.hasText(configToken) ? configToken.trim() : envToken.trim();
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(25))
                .header("Accept", "application/vnd.github+json")
                .header("User-Agent", "trace-system-github-sync")
                .header("X-GitHub-Api-Version", "2022-11-28")
                .header("Cache-Control", "no-cache")
                .GET();
        if (StringUtils.hasText(token)) {
            builder.header("Authorization", "Bearer " + token);
        }
        try {
            HttpResponse<String> res = httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() == 200) {
                return objectMapper.readTree(res.body());
            }
            throw httpError(res);
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            log.warn("GitHub 请求失败：{} {}", url, e.getMessage());
            throw new BusinessException(502, "GitHub 请求失败：" + e.getMessage());
        }
    }

    private BusinessException httpError(HttpResponse<String> res) {
        String upstream = "";
        try {
            JsonNode err = objectMapper.readTree(res.body());
            upstream = err.path("message").asText("");
        } catch (Exception ignored) {
            // 非 JSON 响应时忽略
        }
        String msg = switch (res.statusCode()) {
            case 401 -> "GitHub Token 无效或已过期";
            case 403, 429 -> "GitHub 接口限流或权限不足（" + res.statusCode() + "），请配置 Token 或稍后重试";
            case 404 -> "仓库不存在，或为私有仓库且未授权";
            default -> "GitHub 接口返回 " + res.statusCode();
        };
        return new BusinessException(502, msg + (StringUtils.hasText(upstream) ? "：" + upstream : ""));
    }
}
