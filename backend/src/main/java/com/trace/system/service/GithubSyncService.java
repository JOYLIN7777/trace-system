package com.trace.system.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.dto.github.GithubSyncConfigReq;
import com.trace.system.dto.github.GithubSyncConfigResp;
import com.trace.system.dto.github.GithubSyncResult;
import com.trace.system.dto.sync.UserDataItem;
import com.trace.system.dto.sync.UserDataSaveReq;
import com.trace.system.entity.GithubSyncConfig;
import com.trace.system.exception.BusinessException;
import com.trace.system.exception.GithubRateLimitException;
import com.trace.system.mapper.GithubSyncMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

/**
 * GitHub 增量同步服务：手动「重新同步」与后端定时轮询共用同一条链路。
 * <p>
 * 1) 按项目配置读取仓库、分支与 Token（AES-256-GCM 密文）；<br>
 * 2) 从 GitHub 拉取最新提交，遇到已入库的 commit hash 即停止，按 hash 去重；<br>
 * 3) 新提交转为前端 ChangeRecord 结构，追加到 user_data_store 的 trace-user-archives；<br>
 * 4) 更新时间戳使各端口浏览器下次拉取时自动拿到新档案；向量索引由前端检测到档案变化后增量重建。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class GithubSyncService {

    private static final String ARCHIVES_KEY = "trace-user-archives";
    private static final Pattern REPO_PATTERN = Pattern.compile("^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$");
    private static final Pattern FIX = Pattern.compile("^(fix|hotfix)|修复|根治|纠正|修正|报错|异常|失败|崩溃|错位|裁切|不生效|失效|不再|避免", Pattern.CASE_INSENSITIVE);
    private static final Pattern ADD = Pattern.compile("新增|实现|支持|增加|添加|接入|引入|扩展");
    private static final Pattern DELETE = Pattern.compile("删除|移除|下线|去掉|撤掉|清理");
    private static final Pattern REFACTOR = Pattern.compile("重构|改造|重做|改用|换成|迁移|拆分|抽取|统一|升级");
    private static final Pattern CONFIG = Pattern.compile("配置|部署|docker|compose|ci|脚本|依赖|环境变量|镜像", Pattern.CASE_INSENSITIVE);
    private static final Pattern BREAKING = Pattern.compile("BREAKING|不兼容|破坏性", Pattern.CASE_INSENSITIVE);

    private final GithubSyncMapper githubSyncMapper;
    private final GithubClient githubClient;
    private final SecretCipher secretCipher;
    private final UserDataService userDataService;
    private final ObjectMapper objectMapper;

    @Value("${trace.github.max-pages:5}")
    private int maxPages;

    @Value("${trace.github.max-new-per-sync:20}")
    private int maxNewPerSync;

    @Value("${trace.github.max-diff-per-sync:3}")
    private int maxDiffPerSync;

    /** 同一项目同一时刻只允许一次同步（手动与定时可能撞车） */
    private final ConcurrentHashMap<String, Object> locks = new ConcurrentHashMap<>();

    /** 记录每个项目已提示过的限流窗口截止时间，同一窗口内不重复写库与日志 */
    private final ConcurrentHashMap<String, Long> limitedNotified = new ConcurrentHashMap<>();

    // ---------- 配置管理 ----------

    public List<GithubSyncConfigResp> listConfigs() {
        List<GithubSyncConfigResp> out = new ArrayList<>();
        for (GithubSyncConfig c : githubSyncMapper.listAll()) out.add(describe(c));
        return out;
    }

    public GithubSyncConfigResp getConfig(String projectCode) {
        GithubSyncConfig c = githubSyncMapper.selectByProject(projectCode);
        return c == null ? null : describe(c);
    }

    @Transactional(rollbackFor = Exception.class)
    public GithubSyncConfigResp saveConfig(String projectCode, GithubSyncConfigReq req) {
        if (req == null) throw new BusinessException("配置内容不能为空");
        String repo = normalizeRepo(req.getRepo());
        if (!REPO_PATTERN.matcher(repo).matches()) {
            throw new BusinessException("仓库地址格式应为 owner/repo");
        }
        GithubSyncConfig cur = githubSyncMapper.selectByProject(projectCode);
        GithubSyncConfig next = cur == null ? new GithubSyncConfig() : cur;
        next.setProjectCode(projectCode);
        next.setRepo(repo);
        next.setBranch(StringUtils.hasText(req.getBranch()) ? req.getBranch().trim() : "main");
        next.setEnabled(req.getEnabled() == null || req.getEnabled());
        if (StringUtils.hasText(req.getToken())) {
            next.setTokenEnc(secretCipher.encrypt(req.getToken()));
        }
        if (next.getUpdateTime() == null || next.getUpdateTime() == 0L) {
            next.setUpdateTime(System.currentTimeMillis());
        } else {
            next.setUpdateTime(System.currentTimeMillis());
        }
        if (cur == null) githubSyncMapper.upsert(next);
        else githubSyncMapper.upsert(next);
        return describe(githubSyncMapper.selectByProject(projectCode));
    }

    public void deleteConfig(String projectCode) {
        githubSyncMapper.deleteByProject(projectCode);
    }

    public List<Map<String, Object>> listLogs(String projectCode, int limit) {
        return githubSyncMapperLogs(projectCode, limit);
    }

    private List<Map<String, Object>> githubSyncMapperLogs(String projectCode, int limit) {
        int n = Math.max(1, Math.min(200, limit));
        return StringUtils.hasText(projectCode)
                ? githubSyncMapper.listLogs(projectCode, n)
                : Collections.emptyList();
    }

    private GithubSyncConfigResp describe(GithubSyncConfig c) {
        String plain = StringUtils.hasText(c.getTokenEnc()) ? secretCipher.decrypt(c.getTokenEnc()) : "";
        return new GithubSyncConfigResp(
                c.getProjectCode(), c.getRepo(), c.getBranch(),
                c.getEnabled() == null || c.getEnabled(),
                githubClient.hasToken(plain), githubClient.mask(plain),
                c.getLastCommitSha(), c.getLastSyncAt(),
                c.getLastSyncStatus(), c.getLastSyncMessage());
    }

    /** 兼容 GitHub URL、git@ 与 owner/repo 三种写法 */
    private String normalizeRepo(String raw) {
        if (!StringUtils.hasText(raw)) return "";
        String s = raw.trim();
        if (s.startsWith("git@github.com:")) return s.substring("git@github.com:".length()).replaceAll("\\.git$", "");
        int idx = s.indexOf("github.com/");
        if (idx >= 0) {
            s = s.substring(idx + "github.com/".length());
            int q = s.indexOf('?');
            if (q >= 0) s = s.substring(0, q);
            return s.replaceAll("/$", "").replaceAll("\\.git$", "");
        }
        return s.replaceAll("\\.git$", "");
    }

    // ---------- 提交详情查询 ----------

    /**
     * 查询当前项目 GitHub 仓库某次提交的提交说明与文件修改行（patch），可按文件路径/文件名过滤。
     * <p>
     * 供平台只读工具 trace_get_commit_detail 使用：返回真实 GitHub diff，不依赖本地档案是否已同步该提交。
     * </p>
     */
    public Map<String, Object> commitDetail(String projectCode, String commit, String file) {
        if (!StringUtils.hasText(projectCode)) {
            throw new BusinessException("缺少项目上下文，无法查询提交详情");
        }
        if (!StringUtils.hasText(commit)) {
            throw new BusinessException("commit 不能为空（如 3a4e1cb）");
        }
        GithubSyncConfig config = githubSyncMapper.selectByProject(projectCode.trim());
        if (config == null || !StringUtils.hasText(config.getRepo())) {
            throw new BusinessException("当前项目尚未配置 GitHub 仓库同步，无法查询提交详情");
        }
        String repo = config.getRepo();
        String token = StringUtils.hasText(config.getTokenEnc()) ? secretCipher.decrypt(config.getTokenEnc()) : "";
        String filter = StringUtils.hasText(file) ? file.trim() : "";
        JsonNode detail;
        try {
            detail = githubClient.commitDetail(repo, commit.trim(), token);
        } catch (BusinessException e) {
            Map<String, Object> fallback = commitDetailFromArchive(projectCode.trim(), commit.trim(), repo, filter);
            if (fallback != null) {
                log.info("GitHub 提交详情暂不可用，使用本地同步的真实 diff 兜底：project={} commit={} reason={}",
                        projectCode.trim(), commit.trim(), e.getMessage());
                return fallback;
            }
            throw e;
        }
        String sha = detail.path("sha").asText(commit.trim());
        JsonNode commitNode = detail.path("commit");

        List<String> availableFiles = new ArrayList<>();
        List<Map<String, Object>> files = new ArrayList<>();
        boolean truncated = false;
        int maxFiles = filter.isEmpty() ? 10 : 20;
        JsonNode fileNodes = detail.path("files");
        if (fileNodes.isArray()) {
            for (JsonNode f : fileNodes) {
                String name = f.path("filename").asText("");
                if (!StringUtils.hasText(name)) {
                    continue;
                }
                if (availableFiles.size() < 80) {
                    availableFiles.add(name);
                }
                if (!matchesPath(name, filter)) {
                    continue;
                }
                if (files.size() >= maxFiles) {
                    truncated = true;
                    continue;
                }
                Map<String, Object> view = new LinkedHashMap<>();
                view.put("filename", name);
                view.put("status", f.path("status").asText(""));
                view.put("additions", f.path("additions").asInt(0));
                view.put("deletions", f.path("deletions").asInt(0));
                view.put("changes", f.path("changes").asInt(0));
                String patch = f.path("patch").asText("");
                if (StringUtils.hasText(patch)) {
                    if (patch.length() > 6000) {
                        patch = patch.substring(0, 6000) + "\n…（patch 过长已截断）";
                        truncated = true;
                    }
                    view.put("patch", patch);
                } else {
                    view.put("patch", "");
                    view.put("note", "该文件没有文本 diff（可能为二进制、大文件或纯重命名）");
                }
                files.add(view);
            }
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("projectCode", projectCode.trim());
        result.put("repo", repo);
        result.put("commit", shortSha(sha));
        result.put("sha", sha);
        result.put("htmlUrl", detail.path("html_url").asText(""));
        result.put("message", commitNode.path("message").asText(""));
        result.put("author", defaultAuthor(detail, commitNode));
        result.put("date", commitNode.path("author").path("date").asText(""));
        JsonNode stats = detail.path("stats");
        result.put("stats", Map.of(
                "additions", stats.path("additions").asInt(0),
                "deletions", stats.path("deletions").asInt(0),
                "total", stats.path("total").asInt(0)));
        result.put("fileFilter", filter);
        result.put("files", files);
        result.put("fileCount", files.size());
        result.put("totalFiles", fileNodes.isArray() ? fileNodes.size() : 0);
        result.put("truncated", truncated);
        if (!filter.isEmpty() && files.isEmpty()) {
            result.put("message", "提交 " + shortSha(sha) + " 中未找到匹配文件：" + filter);
            result.put("availableFiles", availableFiles);
        }
        return result;
    }

    private static String defaultAuthor(JsonNode detail, JsonNode commitNode) {
        String login = detail.path("author").path("login").asText("");
        return StringUtils.hasText(login) ? login : commitNode.path("author").path("name").asText("");
    }

    private static boolean matchesPath(String filename, String filter) {
        if (!StringUtils.hasText(filter)) {
            return true;
        }
        String n = filename.replace('\\', '/').toLowerCase(Locale.ROOT);
        String f = filter.trim().replace('\\', '/').toLowerCase(Locale.ROOT);
        return n.equals(f) || n.endsWith("/" + f) || n.contains(f);
    }

    /**
     * GitHub 限流/暂不可用时的兜底：从 trace-user-archives 已同步的真实提交 diff 中读取并过滤文件。
     */
    private Map<String, Object> commitDetailFromArchive(String projectCode, String commit, String repo, String filter) {
        UserDataItem item = userDataService.get(ARCHIVES_KEY);
        if (item == null || !StringUtils.hasText(item.getPayload())) {
            return null;
        }
        Map<String, Object> archives;
        try {
            archives = parseObject(item.getPayload());
        } catch (Exception e) {
            return null;
        }
        Object bucketObj = archives.get(projectCode);
        if (!(bucketObj instanceof Map<?, ?> bucket)) {
            return null;
        }
        Object rawChanges = bucket.get("changes");
        if (!(rawChanges instanceof List<?> changes)) {
            return null;
        }
        String key = commit.toLowerCase(Locale.ROOT);
        Map<?, ?> hit = null;
        for (Object o : changes) {
            if (!(o instanceof Map<?, ?> m)) {
                continue;
            }
            String hash = str(m.get("commitHash")).toLowerCase(Locale.ROOT);
            if (StringUtils.hasText(hash) && (hash.equals(key) || key.startsWith(hash) || hash.startsWith(key))) {
                hit = m;
                break;
            }
        }
        if (hit == null) {
            return null;
        }
        String diff = str(hit.get("diff"));
        List<String> availableFiles = new ArrayList<>();
        Object rawFiles = hit.get("changedFiles");
        if (rawFiles instanceof List<?> fileList) {
            for (Object f : fileList) {
                String name = str(f);
                if (StringUtils.hasText(name)) {
                    availableFiles.add(name);
                }
            }
        }
        List<Map<String, Object>> files = new ArrayList<>();
        if (StringUtils.hasText(diff)) {
            for (String chunk : diff.split("(?=diff --git a/)")) {
                String name = filenameFromDiffChunk(chunk);
                if (!StringUtils.hasText(name)) {
                    continue;
                }
                if (!availableFiles.contains(name)) {
                    availableFiles.add(name);
                }
                if (!matchesPath(name, filter)) {
                    continue;
                }
                if (files.size() >= 20) {
                    break;
                }
                String[] lines = chunk.split("\\R", 4);
                String patch = lines.length >= 4 ? lines[3] : chunk;
                if (patch.length() > 6000) {
                    patch = patch.substring(0, 6000) + "\n…（patch 过长已截断）";
                }
                Map<String, Object> view = new LinkedHashMap<>();
                view.put("filename", name);
                view.put("patch", patch);
                files.add(view);
            }
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("projectCode", projectCode);
        result.put("repo", repo);
        result.put("commit", str(hit.get("commitHash")));
        result.put("sha", str(hit.get("commitHash")));
        result.put("message", str(hit.get("summary")));
        result.put("author", str(hit.get("author")));
        result.put("date", str(hit.get("createdAt")));
        result.put("fileFilter", filter);
        result.put("files", files);
        result.put("fileCount", files.size());
        result.put("totalFiles", availableFiles.size());
        result.put("degraded", true);
        result.put("degradedReason", "GitHub 接口限流或暂不可用，已使用本地同步的真实提交 diff");
        if (!filter.isEmpty() && files.isEmpty()) {
            result.put("message", "提交 " + str(hit.get("commitHash")) + " 中未找到匹配文件：" + filter);
            result.put("availableFiles", availableFiles);
        }
        return result;
    }

    private static String filenameFromDiffChunk(String chunk) {
        if (chunk == null) {
            return "";
        }
        String first = chunk.split("\\R", 2)[0];
        if (!first.startsWith("diff --git a/")) {
            return "";
        }
        String rest = first.substring("diff --git a/".length());
        int sep = rest.indexOf(" b/");
        return sep > 0 ? rest.substring(0, sep).trim() : "";
    }

    // ---------- 增量同步 ----------

    /** 手动触发：即使轮询已关闭也允许同步 */
    public GithubSyncResult syncNow(String projectCode) {
        GithubSyncConfig config = githubSyncMapper.selectByProject(projectCode);
        if (config == null) throw new BusinessException("该项目尚未配置 GitHub 同步");
        synchronized (locks.computeIfAbsent(projectCode, k -> new Object())) {
            try {
                GithubSyncResult result = doSync(config, "MANUAL");
                limitedNotified.remove(projectCode);
                return result;
            } catch (GithubRateLimitException e) {
                markLimited(config, e.getRetryAt(), "MANUAL");
                throw e;
            }
        }
    }

    /** 定时轮询：只处理 enabled = true 的配置，单个项目失败不影响其他项目；
     *  处于限流窗口时直接跳过并标记 LIMITED，不再反复请求 GitHub、也不刷失败日志。 */
    public void pollAll() {
        int projects = 0;
        int addedTotal = 0;
        for (GithubSyncConfig config : githubSyncMapper.listEnabled()) {
            projects++;
            try {
                if (githubClient.isRateLimited()) {
                    markLimited(config, githubClient.rateLimitedUntil(), "POLL");
                    continue;
                }
                synchronized (locks.computeIfAbsent(config.getProjectCode(), k -> new Object())) {
                    GithubSyncResult r = doSync(config, "POLL");
                    addedTotal += r.getNewCommits();
                    limitedNotified.remove(config.getProjectCode());
                    log.info("GitHub 轮询 project={}：{}", config.getProjectCode(), r.getMessage());
                }
            } catch (GithubRateLimitException e) {
                markLimited(config, e.getRetryAt(), "POLL");
            } catch (Exception e) {
                if (githubClient.isRateLimited()) {
                    markLimited(config, githubClient.rateLimitedUntil(), "POLL");
                    continue;
                }
                log.warn("GitHub 轮询失败 project={}：{}", config.getProjectCode(), e.getMessage());
                try {
                    long now = System.currentTimeMillis();
                    githubSyncMapper.updateSyncResult(config.getProjectCode(), "FAILURE",
                            clip("轮询失败：" + e.getMessage()), 0, null, now);
                    githubSyncMapper.insertLog(config.getProjectCode(), "FAILURE",
                            clip("轮询失败：" + e.getMessage()), 0, "POLL", now);
                } catch (Exception inner) {
                    log.warn("GitHub 轮询失败状态落库失败：{}", inner.getMessage());
                }
            }
        }
        log.info("GitHub 定时轮询完成：检查 {} 个项目，新增 {} 条提交", projects, addedTotal);
    }

    /** 记录限流状态：同一限流窗口内只写一次库与日志，窗口结束自动恢复轮询 */
    private void markLimited(GithubSyncConfig config, long retryAt, String triggerType) {
        String projectCode = config.getProjectCode();
        long until = retryAt > 0 ? retryAt : (System.currentTimeMillis() / 60_000L + 1L) * 60_000L;
        Long previous = limitedNotified.put(projectCode, until);
        String message = limitedMessage(config, until);
        if (previous != null && previous == until) {
            log.debug("GitHub 轮询 project={} 仍在限流窗口内，等待 {} 自动恢复", projectCode, GithubClient.formatRetryAt(until));
            return;
        }
        log.warn("GitHub {} project={}：{}", "MANUAL".equals(triggerType) ? "同步" : "轮询", projectCode, message);
        try {
            long now = System.currentTimeMillis();
            long keepSyncAt = config.getLastSyncAt() == null ? now : config.getLastSyncAt();
            githubSyncMapper.updateSyncResult(projectCode, "LIMITED", clip(message), 0, null, keepSyncAt);
            githubSyncMapper.insertLog(projectCode, "LIMITED", clip(message), 0, triggerType, now);
        } catch (Exception inner) {
            log.warn("GitHub 限流状态落库失败：{}", inner.getMessage());
        }
    }

    private String limitedMessage(GithubSyncConfig config, long retryAt) {
        String plain = StringUtils.hasText(config.getTokenEnc()) ? secretCipher.decrypt(config.getTokenEnc()) : "";
        String hint = githubClient.hasToken(plain) ? "Token 配额已用尽" : "匿名访问每小时 60 次，配置 Token 可提升至 5000 次";
        return "GitHub 接口限流，预计 " + GithubClient.formatRetryAt(retryAt) + " 自动恢复（" + hint + "）";
    }

    private GithubSyncResult doSync(GithubSyncConfig config, String triggerType) {
        String projectCode = config.getProjectCode();
        String repo = config.getRepo();
        String branch = StringUtils.hasText(config.getBranch()) ? config.getBranch() : "main";
        String token = StringUtils.hasText(config.getTokenEnc()) ? secretCipher.decrypt(config.getTokenEnc()) : "";

        UserDataItem archiveItem = userDataService.get(ARCHIVES_KEY);
        if (archiveItem == null || !StringUtils.hasText(archiveItem.getPayload())) {
            throw new BusinessException("服务端还没有项目档案数据，请先在页面完成一次同步");
        }
        Map<String, Object> archives = parseObject(archiveItem.getPayload());
        Object rawArchive = archives.get(projectCode);
        if (!(rawArchive instanceof Map)) {
            throw new BusinessException("项目档案不存在：" + projectCode);
        }
        @SuppressWarnings("unchecked")
        Map<String, Object> archive = (Map<String, Object>) rawArchive;
        Object rawChanges = archive.get("changes");
        List<Object> existing = rawChanges instanceof List
                ? new ArrayList<>((List<Object>) rawChanges)
                : new ArrayList<>();
        Set<String> known = knownCommitKeys(existing, config.getLastCommitSha());

        List<JsonNode> fresh = new ArrayList<>();
        boolean reachedKnown = false;
        for (int page = 1; page <= Math.max(1, maxPages); page++) {
            JsonNode items = githubClient.listCommits(repo, branch, page, token);
            if (!items.isArray() || items.isEmpty()) break;
            for (JsonNode c : items) {
                String sha = c.path("sha").asText("");
                if (!StringUtils.hasText(sha)) continue;
                if (known.contains(sha) || known.contains(shortSha(sha))) {
                    reachedKnown = true;
                    break;
                }
                fresh.add(c);
                if (fresh.size() >= Math.max(1, maxNewPerSync)) break;
            }
            if (reachedKnown || fresh.size() >= Math.max(1, maxNewPerSync) || items.size() < 100) break;
        }

        List<Object> added = new ArrayList<>();
        List<Map<String, String>> addedView = new ArrayList<>();
        long nextId = maxId(existing) + 1;
        // 拉取 diff 会逐条消耗配额：除单轮上限外，还给后续轮询的提交列表请求预留 4 次配额
        int remainingQuota = githubClient.remainingQuota();
        int diffLimit = Math.max(0, maxDiffPerSync);
        if (remainingQuota >= 0) {
            diffLimit = Math.min(diffLimit, Math.max(0, remainingQuota - 4));
        }
        int idx = 0;
        for (JsonNode c : fresh) {
            String sha = c.path("sha").asText("");
            Map<String, Object> change = buildChange(c, projectCode, repo, branch, sha, token, idx++ < diffLimit);
            change.put("id", nextId++);
            added.add(change);
            Map<String, String> view = new LinkedHashMap<>();
            view.put("changeNo", str(change.get("changeNo")));
            view.put("summary", str(change.get("summary")));
            addedView.add(view);
        }
        // GitHub 按时间倒序返回（新→旧），直接放在档案前面即可保持最新在前
        List<Object> merged = new ArrayList<>(added);
        merged.addAll(existing);
        archive.put("changes", merged);
        archives.put(projectCode, archive);

        String payload;
        try {
            payload = objectMapper.writeValueAsString(archives);
        } catch (Exception e) {
            throw new BusinessException("变更记录序列化失败：" + e.getMessage());
        }
        long oldTs = archiveItem.getUpdatedAt() == null ? 0L : archiveItem.getUpdatedAt();
        long now = Math.max(System.currentTimeMillis(), oldTs + 1);
        UserDataSaveReq saveReq = new UserDataSaveReq();
        saveReq.setPayload(payload);
        saveReq.setUpdatedAt(now);
        userDataService.save(ARCHIVES_KEY, saveReq);

        // 记录本轮拉到的最新提交；去重仍以档案中已有的 commitHash 为准
        String lastSha = fresh.isEmpty() ? config.getLastCommitSha()
                : fresh.get(0).path("sha").asText("");
        String status = "SUCCESS";
        String msg = fresh.isEmpty()
                ? "没有新提交"
                : "新增 " + fresh.size() + " 条提交";
        githubSyncMapper.updateSyncResult(projectCode, status, msg, fresh.size(), lastSha, now);
        githubSyncMapper.insertLog(projectCode, status, msg, fresh.size(), triggerType, now);

        GithubSyncResult result = new GithubSyncResult();
        result.setProjectCode(projectCode);
        result.setNewCommits(fresh.size());
        result.setTotalChanges(merged.size());
        result.setMessage(msg);
        result.setAdded(addedView);
        return result;
    }

    private Map<String, Object> buildChange(JsonNode c, String projectCode, String repo, String branch,
                                            String sha, String token, boolean withDiff) {
        JsonNode commit = c.path("commit");
        String message = commit.path("message").asText("");
        String[] parts = message.split("\\R", 2);
        String title = parts.length > 0 ? parts[0].trim() : "";
        String body = parts.length > 1 ? parts[1].trim() : "";
        String date = commit.path("author").path("date").asText("");
        String author = c.path("author").path("login").asText("");
        if (!StringUtils.hasText(author)) author = commit.path("author").path("name").asText("unknown");
        String shortSha = shortSha(sha);
        String createdAt = date.length() >= 19 ? date.substring(0, 19) : date;

        Map<String, Object> change = new LinkedHashMap<>();
        change.put("id", 0); // 由调用方覆盖为递增编号
        change.put("projectCode", projectCode);
        change.put("changeNo", "CHG-" + shortSha);
        change.put("summary", clip(title.isEmpty() ? "(无提交说明)" : title, 200));
        change.put("changeType", classify(title));
        change.put("reason", StringUtils.hasText(body) ? body : title);
        change.put("source", "GitHub " + repo + " 自动同步");
        change.put("requester", author);
        change.put("author", author);
        change.put("reviewer", "");
        change.put("commitHash", shortSha);
        change.put("branch", branch);
        change.put("affectedApis", new ArrayList<>());
        change.put("affectedPages", new ArrayList<>());
        change.put("breaking", BREAKING.matcher(message).find());
        change.put("notes", "");
        change.put("status", "已发布");
        change.put("version", branch);
        change.put("createdAt", createdAt);
        change.put("publishedAt", createdAt);
        if (withDiff && !githubClient.isRateLimited()) {
            try {
                JsonNode detail = githubClient.commitDetail(repo, sha, token);
                List<String> files = new ArrayList<>();
                StringBuilder diff = new StringBuilder();
                JsonNode fileNodes = detail.path("files");
                if (fileNodes.isArray()) {
                    for (JsonNode f : fileNodes) {
                        String name = f.path("filename").asText("");
                        if (!StringUtils.hasText(name)) continue;
                        if (files.size() < 40) files.add(name);
                        String patch = f.path("patch").asText("");
                        if (StringUtils.hasText(patch)) {
                            diff.append("diff --git a/").append(name).append(" b/").append(name).append('\n');
                            diff.append("--- a/").append(name).append("\n+++ b/").append(name).append('\n');
                            diff.append(patch).append('\n');
                        }
                    }
                }
                change.put("changedFiles", files);
                if (diff.length() > 0) change.put("diff", diff.toString());
            } catch (GithubRateLimitException e) {
                log.info("GitHub 限流中，跳过本次提交 diff 拉取 sha={}", shortSha);
            } catch (Exception e) {
                log.warn("拉取提交 diff 失败（不影响变更登记）sha={}：{}", shortSha, e.getMessage());
            }
        }
        return change;
    }

    private String classify(String msg) {
        if (FIX.matcher(msg).find()) return "修复";
        if (ADD.matcher(msg).find()) return "新增";
        if (DELETE.matcher(msg).find()) return "删除";
        if (REFACTOR.matcher(msg).find()) return "重构";
        if (CONFIG.matcher(msg).find()) return "配置";
        return "修改";
    }

    private Set<String> knownCommitKeys(List<Object> changes, String lastSha) {
        Set<String> keys = new HashSet<>();
        if (StringUtils.hasText(lastSha)) keys.add(lastSha);
        for (Object o : changes) {
            if (!(o instanceof Map)) continue;
            @SuppressWarnings("unchecked")
            Map<String, Object> m = (Map<String, Object>) o;
            String hash = str(m.get("commitHash"));
            if (StringUtils.hasText(hash)) keys.add(hash);
            String no = str(m.get("changeNo"));
            if (no.startsWith("CHG-")) keys.add(no.substring(4));
        }
        return keys;
    }

    private long maxId(List<Object> changes) {
        long max = 0;
        for (Object o : changes) {
            if (!(o instanceof Map)) continue;
            @SuppressWarnings("unchecked")
            Map<String, Object> m = (Map<String, Object>) o;
            try {
                String v = str(m.get("id"));
                if (StringUtils.hasText(v)) max = Math.max(max, Long.parseLong(v));
            } catch (NumberFormatException ignored) {
                // 旧数据可能没有数字 id
            }
        }
        return max;
    }

    private Map<String, Object> parseObject(String json) {
        try {
            Map<String, Object> obj = objectMapper.readValue(json, new TypeReference<Map<String, Object>>() {});
            return obj == null ? new LinkedHashMap<>() : obj;
        } catch (Exception e) {
            throw new BusinessException("项目档案 JSON 解析失败：" + e.getMessage());
        }
    }

    private static String shortSha(String sha) {
        return sha == null ? "" : (sha.length() >= 7 ? sha.substring(0, 7) : sha);
    }

    private static String str(Object v) {
        return v == null ? "" : String.valueOf(v);
    }

    private static String clip(String s) {
        return clip(s, 500);
    }

    private static String clip(String s, int max) {
        if (s == null) return "";
        return s.length() <= max ? s : s.substring(0, max);
    }
}
