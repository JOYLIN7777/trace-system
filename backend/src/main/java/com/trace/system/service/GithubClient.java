package com.trace.system.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.exception.BusinessException;
import com.trace.system.exception.GithubRateLimitException;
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
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

/**
 * GitHub REST 客户端（仅使用 JDK HttpClient，无第三方依赖）。
 * <p>
 * API 地址可通过 trace.github.api-base 覆盖，便于在内网/测试环境指向镜像或 mock 服务。
 * 内置限流感知：解析 X-RateLimit-Remaining / X-RateLimit-Reset / Retry-After，
 * 在配额耗尽窗口内直接短路并抛出 {@link GithubRateLimitException}，不再反复打 GitHub。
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

    /** 限流窗口截止时间（epoch 毫秒），窗口内所有请求直接短路 */
    private final AtomicLong rateLimitedUntil = new AtomicLong(0L);

    /** 最近一次响应里的剩余配额；-1 表示未知（未收到响应或窗口刚过期） */
    private final AtomicInteger rateLimitRemaining = new AtomicInteger(-1);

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

    /** 当前是否处于限流窗口内 */
    public boolean isRateLimited() {
        return System.currentTimeMillis() < rateLimitedUntil.get();
    }

    /** 限流窗口截止时间（epoch 毫秒）；未限流时为 0 */
    public long rateLimitedUntil() {
        long until = rateLimitedUntil.get();
        return until > System.currentTimeMillis() ? until : 0L;
    }

    /** 最近一次响应里的剩余配额，未知时返回 -1 */
    public int remainingQuota() {
        return isRateLimited() ? 0 : rateLimitRemaining.get();
    }

    /** 把恢复时间格式化为北京时间（当天 HH:mm，跨天 MM-dd HH:mm） */
    public static String formatRetryAt(long epochMillis) {
        ZoneId zone = ZoneId.of("Asia/Shanghai");
        ZonedDateTime at = Instant.ofEpochMilli(epochMillis).atZone(zone);
        ZonedDateTime now = ZonedDateTime.now(zone);
        String pattern = at.toLocalDate().equals(now.toLocalDate()) ? "HH:mm" : "MM-dd HH:mm";
        return DateTimeFormatter.ofPattern(pattern).format(at);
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

    private final ConcurrentHashMap<String, CachedResponse> commitCache =
            new ConcurrentHashMap<>();

    /** 带 ETag 的条件 GET：304 直接复用上次结果，不占 GitHub 速率配额 */
    private JsonNode getCached(String path, String configToken, String cacheKey) {
        ensureNotRateLimited(configToken);
        CachedResponse cached = commitCache.get(cacheKey);
        String base = StringUtils.hasText(apiBase) ? apiBase.trim() : "https://api.github.com";
        String url = base.endsWith("/") ? base.substring(0, base.length() - 1) + path : base + path;
        String token = resolveToken(configToken);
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
            recordRateLimit(res);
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
            if (isRateLimitedResponse(res)) throw rateLimitError(configToken, rateLimitedUntil.get());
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
        ensureNotRateLimited(configToken);
        String base = StringUtils.hasText(apiBase) ? apiBase.trim() : "https://api.github.com";
        String url = base.endsWith("/") ? base.substring(0, base.length() - 1) + path : base + path;
        String token = resolveToken(configToken);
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
            recordRateLimit(res);
            if (res.statusCode() == 200) {
                return objectMapper.readTree(res.body());
            }
            if (isRateLimitedResponse(res)) throw rateLimitError(configToken, rateLimitedUntil.get());
            throw httpError(res);
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            log.warn("GitHub 请求失败：{} {}", url, e.getMessage());
            throw new BusinessException(502, "GitHub 请求失败：" + e.getMessage());
        }
    }

    private String resolveToken(String configToken) {
        return StringUtils.hasText(configToken) ? configToken.trim() : envToken.trim();
    }

    /** 限流窗口内直接短路，不发 HTTP 请求 */
    private void ensureNotRateLimited(String configToken) {
        long until = rateLimitedUntil.get();
        long now = System.currentTimeMillis();
        if (until > now) {
            throw rateLimitError(configToken, until);
        }
        if (until > 0L) {
            // 限流窗口已过：清空状态，等下一次响应重新校准剩余配额
            rateLimitedUntil.compareAndSet(until, 0L);
            rateLimitRemaining.set(-1);
        }
    }

    /** 解析响应头里的配额信息，并在 403/429 限流或剩余为 0 时记录限流窗口 */
    private void recordRateLimit(HttpResponse<String> res) {
        int status = res.statusCode();
        long now = System.currentTimeMillis();
        int remaining = parseInt(res.headers().firstValue("X-RateLimit-Remaining").orElse(""), -1);
        long resetSec = parseLong(res.headers().firstValue("X-RateLimit-Reset").orElse(""), 0L);
        long resetAt = resetSec > 0 ? resetSec * 1000L : 0L;
        long retryAfterSec = parseLong(res.headers().firstValue("Retry-After").orElse(""), 0L);

        if (status == 200 || status == 304) {
            if (remaining >= 0) rateLimitRemaining.set(remaining);
            if (remaining == 0) {
                // 本次成功后配额刚好归零：提前进入限流窗口，下一轮不再白打 GitHub
                rateLimitedUntil.set(Math.max(rateLimitedUntil.get(), nextResetAt(now, resetAt)));
            }
            return;
        }
        boolean limited = status == 429 || retryAfterSec > 0
                || (status == 403 && (remaining == 0 || bodyMentionsRateLimit(res.body())));
        if (!limited) return;
        long until;
        if (retryAfterSec > 0) {
            // 次要限流通常给 Retry-After 秒数；向上取整到整分钟，保证多轮轮询得到同一个窗口值
            until = ceilToMinute(now + retryAfterSec * 1000L);
        } else if (resetAt > now) {
            until = resetAt;
        } else {
            until = ceilToMinute(now + 60_000L);
        }
        rateLimitRemaining.set(0);
        rateLimitedUntil.set(Math.max(rateLimitedUntil.get(), until));
    }

    private static long nextResetAt(long now, long resetAt) {
        return resetAt > now ? resetAt : ceilToMinute(now + 60_000L);
    }

    private static long ceilToMinute(long epochMillis) {
        return (epochMillis / 60_000L + 1L) * 60_000L;
    }

    private boolean isRateLimitedResponse(HttpResponse<String> res) {
        int status = res.statusCode();
        if (status == 429) return true;
        if (status != 403) return false;
        int remaining = parseInt(res.headers().firstValue("X-RateLimit-Remaining").orElse(""), -1);
        long retryAfter = parseLong(res.headers().firstValue("Retry-After").orElse(""), 0L);
        return remaining == 0 || retryAfter > 0 || bodyMentionsRateLimit(res.body());
    }

    private static boolean bodyMentionsRateLimit(String body) {
        if (!StringUtils.hasText(body)) return false;
        String lower = body.toLowerCase(Locale.ROOT);
        return lower.contains("rate limit") || lower.contains("abuse detection");
    }

    private GithubRateLimitException rateLimitError(String configToken, long until) {
        long retryAt = until > 0 ? until : ceilToMinute(System.currentTimeMillis() + 60_000L);
        String hint = hasToken(configToken)
                ? "Token 配额已用尽"
                : "匿名访问每小时 60 次，配置 Token 可提升至 5000 次";
        return new GithubRateLimitException(retryAt,
                "GitHub 接口限流，预计 " + formatRetryAt(retryAt) + " 自动恢复（" + hint + "）");
    }

    private static int parseInt(String raw, int fallback) {
        if (!StringUtils.hasText(raw)) return fallback;
        try {
            return Integer.parseInt(raw.trim());
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    private static long parseLong(String raw, long fallback) {
        if (!StringUtils.hasText(raw)) return fallback;
        try {
            return Long.parseLong(raw.trim());
        } catch (NumberFormatException e) {
            return fallback;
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
            case 403 -> "GitHub 拒绝访问（403），请检查仓库权限或 Token 权限";
            case 429 -> "GitHub 接口限流（429），请稍后重试";
            case 404 -> "仓库不存在，或为私有仓库且未授权";
            default -> "GitHub 接口返回 " + res.statusCode();
        };
        return new BusinessException(502, msg + (StringUtils.hasText(upstream) ? "：" + upstream : ""));
    }
}
