package com.trace.system.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.dto.sync.UserDataItem;
import com.trace.system.mapper.UserDataStoreMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

/**
 * 从 user_data_store 读取前端同步的项目档案与项目清单。
 * <p>
 * projectCode 非空时严格只读对应分桶；为空时聚合全部分桶以兼容非多项目调用方。
 * 解析结果做 5 秒本地缓存，避免高频工具回调反复解析数 MB 的 JSON。
 * </p>
 */
@Slf4j
@Component
public class ProjectArchiveStore {

    /** user_data_store 中的档案键 */
    public static final String ARCHIVES_KEY = "trace-user-archives";
    /** user_data_store 中的项目列表键 */
    public static final String PROJECTS_KEY = "trace-user-projects";

    private static final long CACHE_TTL_MS = 5_000L;

    private final UserDataStoreMapper userDataStoreMapper;
    private final ObjectMapper objectMapper;

    private volatile CachedNode archivesCache;
    private volatile CachedNode projectsCache;

    private record CachedNode(long loadedAt, JsonNode node) {
    }

    public ProjectArchiveStore(UserDataStoreMapper userDataStoreMapper, ObjectMapper objectMapper) {
        this.userDataStoreMapper = userDataStoreMapper;
        this.objectMapper = objectMapper;
    }

    /**
     * 读取指定项目的接口列表；projectCode 为空时聚合所有项目桶。
     */
    public List<JsonNode> interfaces(String projectCode) {
        return bucketList(projectCode, "interfaces");
    }

    /**
     * 读取指定项目的变更列表；projectCode 为空时聚合所有项目桶。
     */
    public List<JsonNode> changes(String projectCode) {
        return bucketList(projectCode, "changes");
    }

    /**
     * 读取指定项目的运维手册列表；projectCode 为空时聚合所有项目桶。
     */
    public List<JsonNode> runbooks(String projectCode) {
        return bucketList(projectCode, "runbooks");
    }

    /**
     * 读取指定项目的业务链路列表；projectCode 为空时聚合所有项目桶。
     */
    public List<JsonNode> flows(String projectCode) {
        return bucketList(projectCode, "flows");
    }

    /**
     * 读取全部项目基础档案列表（trace-user-projects 数组）。
     */
    public List<JsonNode> projects() {
        JsonNode root = readCached(PROJECTS_KEY, true);
        List<JsonNode> out = new ArrayList<>();
        if (root != null && root.isArray()) {
            root.forEach(out::add);
        }
        return out;
    }

    /**
     * 按 projectCode 查项目基础档案，未找到或编码为空时返回 null（不抛异常）。
     */
    public JsonNode project(String projectCode) {
        if (!StringUtils.hasText(projectCode)) {
            return null;
        }
        String code = projectCode.trim();
        for (JsonNode item : projects()) {
            if (code.equals(item.path("projectCode").asText(""))) {
                return item;
            }
        }
        return null;
    }

    /**
     * 主动失效本地缓存（导入或批量同步后可调用，正常场景依赖 5 秒 TTL 自动刷新）。
     */
    public void invalidateCache() {
        archivesCache = null;
        projectsCache = null;
    }

    private List<JsonNode> bucketList(String projectCode, String field) {
        JsonNode root = readCached(ARCHIVES_KEY, false);
        List<JsonNode> out = new ArrayList<>();
        if (root == null || !root.isObject()) {
            return out;
        }
        if (StringUtils.hasText(projectCode)) {
            JsonNode bucket = root.get(projectCode.trim());
            appendArray(bucket == null ? null : bucket.get(field), out);
            return out;
        }
        Iterator<Map.Entry<String, JsonNode>> it = root.fields();
        while (it.hasNext()) {
            JsonNode bucket = it.next().getValue();
            if (bucket != null && bucket.isObject()) {
                appendArray(bucket.get(field), out);
            }
        }
        return out;
    }

    private static void appendArray(JsonNode node, List<JsonNode> out) {
        if (node != null && node.isArray()) {
            node.forEach(out::add);
        }
    }

    private JsonNode readCached(String key, boolean projects) {
        long now = System.currentTimeMillis();
        CachedNode cached = projects ? projectsCache : archivesCache;
        if (cached != null && now - cached.loadedAt() < CACHE_TTL_MS) {
            return cached.node();
        }
        synchronized (this) {
            now = System.currentTimeMillis();
            cached = projects ? projectsCache : archivesCache;
            if (cached != null && now - cached.loadedAt() < CACHE_TTL_MS) {
                return cached.node();
            }
            JsonNode parsed = loadAndParse(key);
            CachedNode fresh = new CachedNode(now, parsed);
            if (projects) {
                projectsCache = fresh;
            } else {
                archivesCache = fresh;
            }
            return parsed;
        }
    }

    private JsonNode loadAndParse(String key) {
        UserDataItem item = userDataStoreMapper.selectByKey(key);
        if (item == null || !StringUtils.hasText(item.getPayload())) {
            return null;
        }
        try {
            return objectMapper.readTree(item.getPayload());
        } catch (JsonProcessingException e) {
            log.warn("用户档案 JSON 解析失败：key={} error={}", key, e.getMessage());
            return null;
        }
    }
}
