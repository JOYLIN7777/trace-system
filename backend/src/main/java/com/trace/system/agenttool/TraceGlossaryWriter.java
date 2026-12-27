package com.trace.system.agenttool;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.trace.system.dto.sync.UserDataItem;
import com.trace.system.dto.sync.UserDataSaveReq;
import com.trace.system.exception.BusinessException;
import com.trace.system.security.AuthContext;
import com.trace.system.service.ProjectArchiveStore;
import com.trace.system.service.ProjectKnowledgeFeedService;
import com.trace.system.service.UserDataService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 项目术语表写入（受控写工具后端实现）：修改 user_data_store 中 trace-user-projects 的 glossary，
 * 写入后失效项目档案缓存并异步同步平台内置知识库，让新术语尽快可被检索。
 * <p>
 * 角色权限、平台写操作审批由回调链路前置校验；本类只做数据校验与落库，项目范围由平台 context 锁定。
 * 知识库全量同步耗时可能超过回调超时，因此后台串行执行，写操作本身立即返回。
 * </p>
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class TraceGlossaryWriter {

    private static final int MAX_TERM_LENGTH = 80;
    private static final int MAX_MEANING_LENGTH = 800;

    private final ProjectArchiveStore projectArchiveStore;
    private final UserDataService userDataService;
    private final ObjectMapper objectMapper;
    private final ProjectKnowledgeFeedService projectKnowledgeFeedService;
    private final ExecutorService kbSyncExecutor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "glossary-kb-sync");
        t.setDaemon(true);
        return t;
    });

    /**
     * 新增术语：同一项目内术语名称（忽略大小写/首尾空白）不可重复；含义未提供时记为“待补充”。
     */
    public Map<String, Object> addTerm(JsonNode args, String projectCode) {
        return addTerm(args, projectCode, null);
    }

    /**
     * 新增术语（带调用主体，供后台知识库同步签发用户JWT）。
     */
    public synchronized Map<String, Object> addTerm(JsonNode args, String projectCode, AgentToolUserResolver.Caller caller) {
        String code = requireProjectCode(projectCode);
        String term = requireTerm(args, "term");
        String meaning = optionalMeaning(args, "待补充");
        ProjectFile projectFile = loadProjects(code);
        ObjectNode project = projectFile.project();
        ArrayNode glossary = glossaryOf(project);
        for (JsonNode existing : glossary) {
            if (term.equalsIgnoreCase(existing.path("term").asText("").trim())) {
                throw new BusinessException("术语已存在：" + term + "，如需修改请调用修改术语");
            }
        }
        ObjectNode entry = objectMapper.createObjectNode();
        entry.put("term", term);
        entry.put("meaning", meaning);
        glossary.add(entry);
        project.set("glossary", glossary);
        saveProjects(projectFile, glossary.size());

        Map<String, Object> result = baseResult("added", code, term, meaning, glossary.size());
        syncKnowledge(code, caller, result);
        return result;
    }

    /**
     * 修改术语：按现有术语名定位（忽略大小写），可修改含义、改名或两者同时修改。
     */
    public Map<String, Object> updateTerm(JsonNode args, String projectCode) {
        return updateTerm(args, projectCode, null);
    }

    /**
     * 修改术语（带调用主体，供后台知识库同步签发用户JWT）。
     */
    public synchronized Map<String, Object> updateTerm(JsonNode args, String projectCode, AgentToolUserResolver.Caller caller) {
        String code = requireProjectCode(projectCode);
        String term = requireTerm(args, "term");
        boolean hasNewTerm = args != null && args.has("newTerm") && StringUtils.hasText(args.path("newTerm").asText(""));
        boolean hasMeaning = args != null && args.has("meaning");
        String newTerm = hasNewTerm ? requireTerm(args, "newTerm") : term;
        if (!hasNewTerm && !hasMeaning) {
            throw new BusinessException("请至少提供新的含义 meaning 或新术语名称 newTerm");
        }
        ProjectFile projectFile = loadProjects(code);
        ObjectNode project = projectFile.project();
        ArrayNode glossary = glossaryOf(project);
        ObjectNode target = null;
        for (JsonNode item : glossary) {
            if (term.equalsIgnoreCase(item.path("term").asText("").trim())) {
                target = (ObjectNode) item;
                break;
            }
        }
        if (target == null) {
            throw new BusinessException("未找到术语：" + term);
        }
        if (hasNewTerm) {
            for (JsonNode item : glossary) {
                if (item == target) {
                    continue;
                }
                if (newTerm.equalsIgnoreCase(item.path("term").asText("").trim())) {
                    throw new BusinessException("术语名称已存在：" + newTerm);
                }
            }
            target.put("term", newTerm);
        }
        String meaning = target.path("meaning").asText("");
        if (hasMeaning) {
            meaning = optionalMeaning(args, "");
            target.put("meaning", meaning);
        }
        project.set("glossary", glossary);
        saveProjects(projectFile, glossary.size());

        Map<String, Object> result = baseResult("updated", code, newTerm, meaning, glossary.size());
        result.put("previousTerm", term);
        syncKnowledge(code, caller, result);
        return result;
    }

    private Map<String, Object> baseResult(String action, String projectCode, String term, String meaning, int glossaryCount) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("ok", true);
        result.put("action", action);
        result.put("projectCode", projectCode);
        result.put("term", term);
        result.put("meaning", meaning);
        result.put("glossaryCount", glossaryCount);
        return result;
    }

    private void syncKnowledge(String projectCode, AgentToolUserResolver.Caller caller, Map<String, Object> result) {
        if (projectKnowledgeFeedService == null) {
            result.put("knowledgeSyncScheduled", false);
            return;
        }
        result.put("knowledgeSyncScheduled", true);
        AuthContext.AuthUser syncUser = caller == null ? null : new AuthContext.AuthUser(
                caller.userId(), caller.username(), caller.role(), System.currentTimeMillis() + 300_000L);
        kbSyncExecutor.execute(() -> {
            try {
                if (syncUser != null) {
                    AuthContext.set(syncUser);
                }
                projectKnowledgeFeedService.syncProject(projectCode);
                log.info("术语写入后平台知识库同步完成：project={}", projectCode);
            } catch (Exception e) {
                log.warn("术语写入后同步平台知识库失败（数据已保存）：project={} error={}", projectCode, e.getMessage());
            } finally {
                if (syncUser != null) {
                    AuthContext.clear();
                }
            }
        });
    }

    private ProjectFile loadProjects(String projectCode) {
        UserDataItem item = userDataService.get(ProjectArchiveStore.PROJECTS_KEY);
        if (item == null || !StringUtils.hasText(item.getPayload())) {
            throw new BusinessException("服务端还没有项目档案数据，无法写入术语");
        }
        JsonNode root;
        try {
            root = objectMapper.readTree(item.getPayload());
        } catch (Exception e) {
            throw new BusinessException("项目档案 JSON 解析失败：" + e.getMessage());
        }
        if (!(root instanceof ArrayNode projects)) {
            throw new BusinessException("项目档案格式异常：根节点不是数组");
        }
        for (JsonNode node : projects) {
            if (node instanceof ObjectNode project
                    && projectCode.equals(project.path("projectCode").asText("").trim())) {
                return new ProjectFile(projects, project, item.getUpdatedAt());
            }
        }
        throw new BusinessException("项目档案不存在：" + projectCode);
    }

    private ArrayNode glossaryOf(ObjectNode project) {
        JsonNode glossary = project.get("glossary");
        if (glossary instanceof ArrayNode array) {
            return array;
        }
        ArrayNode created = objectMapper.createArrayNode();
        project.set("glossary", created);
        return created;
    }

    private void saveProjects(ProjectFile file, int glossaryCount) {
        String payload;
        try {
            payload = objectMapper.writeValueAsString(file.root());
        } catch (Exception e) {
            throw new BusinessException("项目档案序列化失败：" + e.getMessage());
        }
        long oldTs = file.updatedAt() == null ? 0L : file.updatedAt();
        long now = Math.max(System.currentTimeMillis(), oldTs + 1);
        UserDataSaveReq req = new UserDataSaveReq();
        req.setPayload(payload);
        req.setUpdatedAt(now);
        userDataService.save(ProjectArchiveStore.PROJECTS_KEY, req);
        if (projectArchiveStore != null) {
            projectArchiveStore.invalidateCache();
        }
        log.info("项目术语已写入：project={} glossaryCount={} updatedAt={}",
                file.project().path("projectCode").asText(""), glossaryCount, now);
    }

    private static String requireProjectCode(String projectCode) {
        if (!StringUtils.hasText(projectCode)) {
            throw new BusinessException("缺少项目上下文，无法确定要修改哪个项目的术语");
        }
        return projectCode.trim();
    }

    private static String requireTerm(JsonNode args, String field) {
        String term = args == null ? "" : args.path(field).asText("").trim();
        if (!StringUtils.hasText(term)) {
            throw new BusinessException("术语名称 " + field + " 不能为空");
        }
        if (term.length() > MAX_TERM_LENGTH) {
            throw new BusinessException("术语名称长度不能超过 " + MAX_TERM_LENGTH + " 个字符");
        }
        return term;
    }

    private static String optionalMeaning(JsonNode args, String defaultValue) {
        String meaning = args == null ? "" : args.path("meaning").asText("").trim();
        if (!StringUtils.hasText(meaning)) {
            meaning = defaultValue;
        }
        if (meaning.length() > MAX_MEANING_LENGTH) {
            throw new BusinessException("术语含义长度不能超过 " + MAX_MEANING_LENGTH + " 个字符");
        }
        return meaning;
    }

    private record ProjectFile(ArrayNode root, ObjectNode project, Long updatedAt) {
    }
}
