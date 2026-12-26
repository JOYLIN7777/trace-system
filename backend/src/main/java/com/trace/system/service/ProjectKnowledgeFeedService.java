package com.trace.system.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.common.ResultCode;
import com.trace.system.config.AgentPlatformProperties;
import com.trace.system.dto.KnowledgeFeedItem;
import com.trace.system.exception.BusinessException;
import com.trace.system.platform.PlatformJwtSupport;
import com.trace.system.security.AuthContext;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;

/**
 * 项目知识条目推送服务：从 user_data_store 业务档案构建轻量知识条目并推送到通用Agent平台内置知识库。
 * <p>
 * 本系统不做 Embedding、向量入库或向量检索；分块、超长切片与向量检索均由平台负责。
 * </p>
 */
@Slf4j
@Service
public class ProjectKnowledgeFeedService {

    private static final String SYNC_PATH = "/api/v1/agent/knowledge/sync";
    private static final int MAX_TITLE_LEN = 300;
    private static final int MAX_CONTENT_LEN = 4000;
    private static final int BLOCK_TARGET_LEN = 3500;
    private static final int MAX_KEEP_ID_LEN = 255;
    private static final int MAX_ROUTE_LEN = 500;
    private static final int ERROR_BODY_PREVIEW_LEN = 200;

    private final ProjectArchiveStore projectArchiveStore;
    private final AgentPlatformProperties props;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;

    @Autowired
    public ProjectKnowledgeFeedService(ProjectArchiveStore projectArchiveStore,
                                       AgentPlatformProperties props,
                                       ObjectMapper objectMapper) {
        this(projectArchiveStore, props, objectMapper, HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(3))
                .build());
    }

    public ProjectKnowledgeFeedService(ProjectArchiveStore projectArchiveStore,
                                       AgentPlatformProperties props,
                                       ObjectMapper objectMapper,
                                       HttpClient httpClient) {
        this.projectArchiveStore = projectArchiveStore;
        this.props = props;
        this.objectMapper = objectMapper;
        this.httpClient = httpClient;
    }

    /**
     * 从业务档案构建平台知识条目（project/term/module/table/adr/interface/change/runbook/code/page/flow）。
     */
    public List<KnowledgeFeedItem> buildItems(String projectCode) {
        if (!StringUtils.hasText(projectCode)) {
            return List.of();
        }
        String code = projectCode.trim();
        JsonNode project = projectArchiveStore.project(code);
        List<JsonNode> interfaces = projectArchiveStore.interfaces(code);
        List<JsonNode> changes = projectArchiveStore.changes(code);
        List<JsonNode> runbooks = projectArchiveStore.runbooks(code);
        List<JsonNode> flows = projectArchiveStore.flows(code);
        if (project == null && interfaces.isEmpty() && changes.isEmpty() && runbooks.isEmpty() && flows.isEmpty()) {
            return List.of();
        }

        List<KnowledgeFeedItem> out = new ArrayList<>();
        Set<String> seenKeys = new HashSet<>();
        if (project != null) {
            addProjectChunk(out, seenKeys, code, project, interfaces, changes, runbooks);
            addTermAndModuleChunks(out, seenKeys, code, project);
            addTableChunks(out, seenKeys, code, project, interfaces);
            addAdrChunks(out, seenKeys, code, project);
        }
        addInterfaceChunks(out, seenKeys, code, interfaces);
        addChangeChunks(out, seenKeys, code, changes);
        addRunbookChunks(out, seenKeys, code, runbooks);
        if (project != null) {
            addCodeChunks(out, seenKeys, code, project);
            addPageChunks(out, seenKeys, code, project);
        }
        addFlowChunks(out, seenKeys, code, project, flows);
        return out;
    }

    /**
     * 将单个项目知识同步到平台内置知识库（bizKey = projectCode）。
     */
    public Map<String, Object> syncProject(String projectCode) {
        String code = requireProjectCode(projectCode);
        List<KnowledgeFeedItem> items = buildItems(code);
        JsonNode project = projectArchiveStore.project(code);
        String projectName = defaultText(text(project, "projectName"), code);

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("bizKey", code);
        payload.put("name", projectName + " 知识库");
        payload.put("items", items);

        Map<String, Object> data = postKnowledgeSync(payload);
        log.info("项目知识已推送平台知识库：project={} items={} result={}", code, items.size(), data);
        return data;
    }

    /**
     * 清空平台知识库中指定项目的知识分片（items 传空数组）。
     */
    public Map<String, Object> clearProject(String projectCode) {
        String code = requireProjectCode(projectCode);
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("bizKey", code);
        payload.put("items", List.of());
        return postKnowledgeSync(payload);
    }

    /**
     * 同步项目清单中的全部项目，单项目失败记录 errors 不影响其它项目。
     */
    public Map<String, Object> syncAll() {
        Set<String> codes = new LinkedHashSet<>();
        for (JsonNode p : projectArchiveStore.projects()) {
            String code = text(p, "projectCode").trim();
            if (StringUtils.hasText(code)) {
                codes.add(code);
            }
        }

        int succeeded = 0;
        List<Map<String, Object>> results = new ArrayList<>();
        Map<String, String> errors = new LinkedHashMap<>();
        for (String code : codes) {
            try {
                results.add(syncProject(code));
                succeeded++;
            } catch (Exception e) {
                log.error("项目知识同步平台失败：project={} error={}", code, e.getMessage(), e);
                errors.put(code, e.getMessage() == null ? e.toString() : e.getMessage());
            }
        }

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("totalProjects", codes.size());
        summary.put("succeeded", succeeded);
        summary.put("results", results);
        summary.put("errors", errors);
        return summary;
    }

    private Map<String, Object> postKnowledgeSync(Map<String, Object> payload) {
        String json;
        try {
            json = objectMapper.writeValueAsString(payload);
        } catch (JsonProcessingException e) {
            throw new BusinessException(ResultCode.BUSINESS_ERROR.getCode(), "知识同步请求序列化失败：" + e.getMessage());
        }

        String baseUrl = props.getBaseUrl() == null ? "" : props.getBaseUrl().replaceAll("/$", "");
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(baseUrl + SYNC_PATH))
                .timeout(Duration.ofSeconds(300))
                .header("Content-Type", "application/json")
                .header("Accept", "application/json")
                .header("Authorization", "Bearer " + props.getApiKey())
                .header("X-Tenant-Id", props.getTenantId())
                .header("X-App-Id", props.getAppId());
        AuthContext.AuthUser user = AuthContext.get();
        if (user != null) {
            builder.header("X-User-Id", String.valueOf(user.id()));
            if (StringUtils.hasText(props.getUserJwtSecret())) {
                builder.header("X-User-Token", PlatformJwtSupport.signUserJwt(props, objectMapper, user));
            }
        }

        HttpResponse<String> response;
        try {
            response = httpClient.send(builder.POST(HttpRequest.BodyPublishers.ofString(json, StandardCharsets.UTF_8)).build(),
                    HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new BusinessException(ResultCode.RAG_CALL_FAILED.getCode(), "平台知识同步调用被中断");
        } catch (IOException e) {
            log.error("平台知识同步网络调用失败：error={}", e.getMessage(), e);
            throw new BusinessException(ResultCode.RAG_CALL_FAILED.getCode(), "平台知识同步网络异常：" + e.getMessage());
        }

        String responseBody = response.body() == null ? "" : response.body();
        int status = response.statusCode();
        if (status < 200 || status >= 300) {
            String preview = responseBody.substring(0, Math.min(ERROR_BODY_PREVIEW_LEN, responseBody.length()));
            throw new BusinessException(ResultCode.RAG_CALL_FAILED.getCode(),
                    "平台知识同步失败 HTTP " + status + "：" + preview);
        }

        try {
            JsonNode data = objectMapper.readTree(responseBody).path("data");
            if (data.isObject()) {
                return objectMapper.convertValue(data, new TypeReference<LinkedHashMap<String, Object>>() {
                });
            }
            return new LinkedHashMap<>();
        } catch (Exception e) {
            log.error("平台知识同步响应解析失败：error={}", e.getMessage(), e);
            throw new BusinessException(ResultCode.RAG_CALL_FAILED.getCode(), "平台知识同步响应解析失败：" + e.getMessage());
        }
    }

    private static String requireProjectCode(String projectCode) {
        if (!StringUtils.hasText(projectCode)) {
            throw new BusinessException(ResultCode.PARAM_VALIDATE_FAILED.getCode(), "projectCode 不能为空");
        }
        return projectCode.trim();
    }

    private void addProjectChunk(List<KnowledgeFeedItem> out, Set<String> seenKeys, String code, JsonNode project,
                                 List<JsonNode> interfaces, List<JsonNode> changes, List<JsonNode> runbooks) {
        String name = defaultText(text(project, "projectName"), code);
        List<String> lines = new ArrayList<>();
        lines.add("项目名称：" + name);
        lines.add("项目编码：" + code);
        addLine(lines, "项目描述", text(project, "description"));
        addLine(lines, "架构说明", text(project, "architecture"));
        addLine(lines, "技术栈", joinArray(project.get("techStack"), "、"));
        addLine(lines, "依赖组件", joinArray(project.get("dependencies"), "、"));
        addLine(lines, "启动步骤", joinArray(project.get("setupSteps"), "；"));
        addLine(lines, "访问入口", text(project, "accessEntry"));

        String glossary = joinSummary(project.get("glossary"), 80,
                g -> text(g, "term") + "：" + text(g, "meaning"));
        addLine(lines, "术语表", glossary);
        String modules = joinSummary(project.get("modules"), 80,
                m -> text(m, "name") + "：" + text(m, "desc") + "（负责人：" + text(m, "owner") + "）");
        addLine(lines, "模块清单", modules);
        String adrs = joinSummary(project.get("adrs"), 60,
                a -> text(a, "code") + " " + text(a, "title") + "：" + text(a, "decision"));
        addLine(lines, "架构决策", adrs);

        Map<String, Set<String>> topicTerms = new LinkedHashMap<>();
        Map<String, Set<String>> topicFiles = new LinkedHashMap<>();
        JsonNode evidence = project.get("codeEvidence");
        if (evidence != null && evidence.isArray()) {
            for (JsonNode ev : evidence) {
                String topic = defaultText(text(ev, "topic"), "其他");
                topicTerms.computeIfAbsent(topic, k -> new LinkedHashSet<>()).add(text(ev, "term"));
                topicFiles.computeIfAbsent(topic, k -> new LinkedHashSet<>()).add(text(ev, "file"));
            }
        }
        List<String> topicSummary = new ArrayList<>();
        for (Map.Entry<String, Set<String>> e : topicTerms.entrySet()) {
            List<String> terms = new ArrayList<>(e.getValue());
            String topTerms = String.join("、", terms.subList(0, Math.min(8, terms.size())));
            topicSummary.add(e.getKey() + "：涉及 " + topicFiles.get(e.getKey()).size() + " 个文件，关键词 " + topTerms);
        }
        addLine(lines, "源码线索概况", String.join("\n", topicSummary));
        lines.add("档案规模：接口 " + interfaces.size() + " 个，变更 " + changes.size() + " 条，手册 " + runbooks.size() + " 篇");

        addItem(out, seenKeys, "project", "project:" + code, name,
                String.join("\n", lines), "/projects/" + code, 0);
    }

    private void addTermAndModuleChunks(List<KnowledgeFeedItem> out, Set<String> seenKeys, String code, JsonNode project) {
        JsonNode glossary = project.get("glossary");
        if (glossary != null && glossary.isArray()) {
            for (JsonNode g : glossary) {
                String term = text(g, "term");
                if (!StringUtils.hasText(term)) {
                    continue;
                }
                String content = "术语：" + term + "\n含义：" + text(g, "meaning");
                addItem(out, seenKeys, "term", "term:" + code + ":" + term, term, content,
                        "/projects/" + code + "/glossary", 0);
            }
        }
        JsonNode modules = project.get("modules");
        if (modules != null && modules.isArray()) {
            for (JsonNode m : modules) {
                String name = text(m, "name");
                if (!StringUtils.hasText(name)) {
                    continue;
                }
                String content = "模块：" + name + "\n说明：" + text(m, "desc") + "\n负责人：" + text(m, "owner");
                addItem(out, seenKeys, "module", "module:" + code + ":" + name, name, content,
                        "/projects/" + code + "/architecture", 0);
            }
        }
    }

    private void addTableChunks(List<KnowledgeFeedItem> out, Set<String> seenKeys, String code,
                                JsonNode project, List<JsonNode> interfaces) {
        JsonNode tables = project.get("dataTables");
        if (tables == null || !tables.isArray()) {
            return;
        }
        for (JsonNode t : tables) {
            String name = text(t, "name");
            if (!StringUtils.hasText(name)) {
                continue;
            }
            List<String> fields = new ArrayList<>();
            JsonNode fArr = t.get("fields");
            if (fArr != null && fArr.isArray()) {
                for (JsonNode f : fArr) {
                    if (fields.size() >= 60) {
                        break;
                    }
                    String fn = text(f, "name");
                    String ft = text(f, "type");
                    String fd = text(f, "desc");
                    fields.add(fn + (StringUtils.hasText(ft) ? "(" + ft + ")" : "")
                            + (StringUtils.hasText(fd) ? " " + fd : ""));
                }
            }
            List<String> relatedApis = new ArrayList<>();
            for (JsonNode it : interfaces) {
                if (arrayContains(it.get("relatedTables"), name)) {
                    String apiCode = text(it, "interfaceId");
                    if (StringUtils.hasText(apiCode) && !relatedApis.contains(apiCode)) {
                        relatedApis.add(apiCode);
                    }
                }
            }

            List<String> lines = new ArrayList<>();
            lines.add("表名：" + name);
            addLine(lines, "说明", text(t, "desc"));
            addLine(lines, "所属模块", text(t, "module"));
            addLine(lines, "负责人", text(t, "owner"));
            if (t.path("columns").isNumber() && t.path("columns").asInt() > 0) {
                lines.add("字段数：" + t.path("columns").asInt());
            }
            addLine(lines, "字段", String.join("、", fields));
            addLine(lines, "关联接口", String.join("、", relatedApis.subList(0, Math.min(10, relatedApis.size()))));

            addItem(out, seenKeys, "table", "table:" + code + ":" + name, name,
                    String.join("\n", lines), "/projects/" + code + "/architecture?open=TABLE-" + enc(name), 0);
        }
    }

    private void addAdrChunks(List<KnowledgeFeedItem> out, Set<String> seenKeys, String code, JsonNode project) {
        JsonNode adrs = project.get("adrs");
        if (adrs == null || !adrs.isArray()) {
            return;
        }
        for (JsonNode a : adrs) {
            String adrCode = defaultText(text(a, "code"), text(a, "title"));
            if (!StringUtils.hasText(adrCode)) {
                continue;
            }
            String title = defaultText(text(a, "title"), adrCode);
            String content = "决策编号：" + adrCode + "\n标题：" + title
                    + "\n决策：" + text(a, "decision") + "\n原因：" + text(a, "reason");
            addItem(out, seenKeys, "adr", "adr:" + code + ":" + adrCode, title, content,
                    "/projects/" + code + "/architecture", 0);
        }
    }

    private void addInterfaceChunks(List<KnowledgeFeedItem> out, Set<String> seenKeys, String code, List<JsonNode> interfaces) {
        for (int i = 0; i < interfaces.size(); i++) {
            JsonNode it = interfaces.get(i);
            String interfaceId = defaultText(text(it, "interfaceId"), "id-" + (i + 1));
            String name = defaultText(text(it, "name"), interfaceId);

            List<String> fieldTexts = new ArrayList<>();
            JsonNode fields = it.get("fields");
            if (fields != null && fields.isArray()) {
                for (JsonNode f : fields) {
                    if (fieldTexts.size() >= 80) {
                        break;
                    }
                    String fname = text(f, "name");
                    String ftype = text(f, "type");
                    boolean required = f.path("required").asBoolean(false);
                    String desc = text(f, "description");
                    fieldTexts.add(fname + "(" + ftype + (required ? ",必填" : ",选填")
                            + (StringUtils.hasText(desc) ? "," + desc : "") + ")");
                }
            }

            List<String> lines = new ArrayList<>();
            lines.add("接口编号：" + interfaceId);
            lines.add("名称：" + name);
            lines.add("方法路径：" + (text(it, "method") + " " + text(it, "path")).trim());
            addLine(lines, "所属模块", text(it, "module"));
            addLine(lines, "负责人", text(it, "owner"));
            addLine(lines, "功能说明", text(it, "summary"));
            addLine(lines, "detailRules", text(it, "detailRules"));
            addLine(lines, "字段列表", String.join("；", fieldTexts));
            addLine(lines, "调用", joinArray(it.get("calls"), "、"));
            addLine(lines, "被调用", joinArray(it.get("calledBy"), "、"));
            addLine(lines, "关联表", joinArray(it.get("relatedTables"), "、"));
            addLine(lines, "状态", text(it, "status"));
            addLine(lines, "源码位置", text(it, "sourceFile"));

            addItem(out, seenKeys, "interface", "interface:" + code + ":" + interfaceId, name,
                    String.join("\n", lines), "/projects/" + code + "/interfaces?open=" + enc(interfaceId), 0);
        }
    }

    private void addChangeChunks(List<KnowledgeFeedItem> out, Set<String> seenKeys, String code, List<JsonNode> changes) {
        for (int i = 0; i < changes.size(); i++) {
            JsonNode c = changes.get(i);
            String changeNo = defaultText(text(c, "changeNo"), "change-" + (i + 1));
            String summary = defaultText(text(c, "summary"), changeNo);
            String changedFiles = String.join("、", firstN(joinList(c.get("changedFiles")), 12));

            List<String> lines = new ArrayList<>();
            lines.add("变更编号：" + changeNo);
            lines.add("变更摘要：" + summary);
            addLine(lines, "变更类型", text(c, "changeType"));
            addLine(lines, "状态", text(c, "status"));
            addLine(lines, "变更原因（为什么改）", text(c, "reason"));
            addLine(lines, "作者", text(c, "author"));
            addLine(lines, "需求提出人", text(c, "requester"));
            addLine(lines, "评审人", text(c, "reviewer"));
            addLine(lines, "Commit", text(c, "commitHash"));
            addLine(lines, "分支", text(c, "branch"));
            lines.add("是否破坏性变更：" + (c.path("breaking").asBoolean(false) ? "是（破坏性变更）" : "否"));
            addLine(lines, "受影响接口", joinArray(c.get("affectedApis"), "、"));
            addLine(lines, "受影响页面", joinArray(c.get("affectedPages"), "、"));
            addLine(lines, "改动文件", changedFiles);
            addLine(lines, "注意事项", text(c, "notes"));
            addLine(lines, "创建时间", text(c, "createdAt"));

            addItem(out, seenKeys, "change", "change:" + code + ":" + changeNo, summary,
                    String.join("\n", lines), "/projects/" + code + "/changes?open=" + enc(changeNo), 0);
        }
    }

    private void addRunbookChunks(List<KnowledgeFeedItem> out, Set<String> seenKeys, String code, List<JsonNode> runbooks) {
        for (JsonNode r : runbooks) {
            String id = defaultText(r.path("id").asText(""), text(r, "title"));
            if (!StringUtils.hasText(id)) {
                continue;
            }
            String title = defaultText(text(r, "title"), "运维手册 " + id);
            String route = "/projects/" + code + "/ops?open=" + id;
            String header = "标题：" + title + "\n分类：" + text(r, "category")
                    + "\n严重度：" + text(r, "severity") + "\n负责人：" + text(r, "owner") + "\n正文：";
            String body = text(r, "content");
            List<String> bodyLines = body.isEmpty() ? List.of(title) : List.of(body.split("\n"));
            List<String> blocks = packBlocks(header, bodyLines, BLOCK_TARGET_LEN);
            for (int i = 0; i < blocks.size(); i++) {
                addItem(out, seenKeys, "runbook", "runbook:" + code + ":" + id, title,
                        blocks.get(i), route, i);
            }
        }
    }

    private void addCodeChunks(List<KnowledgeFeedItem> out, Set<String> seenKeys, String code, JsonNode project) {
        JsonNode evidence = project.get("codeEvidence");
        if (evidence == null || !evidence.isArray()) {
            return;
        }
        Map<String, Map<String, List<String>>> byTopic = new LinkedHashMap<>();
        for (JsonNode ev : evidence) {
            String topic = defaultText(text(ev, "topic"), "其他");
            String file = defaultText(text(ev, "file"), "未知文件");
            String line = ev.path("line").asText("");
            String term = text(ev, "term");
            String snippet = text(ev, "snippet");
            String row = file + ":" + line + " [" + term + "] " + snippet;
            byTopic.computeIfAbsent(topic, k -> new LinkedHashMap<>())
                    .computeIfAbsent(file, k -> new ArrayList<>()).add(row);
        }

        for (Map.Entry<String, Map<String, List<String>>> entry : byTopic.entrySet()) {
            String topic = entry.getKey();
            List<String> lines = new ArrayList<>();
            for (List<String> fileRows : entry.getValue().values()) {
                lines.addAll(fileRows);
            }
            String header = "源码线索 · 主题：" + topic + " · 项目：" + code;
            List<String> blocks = packBlocks(header, lines, BLOCK_TARGET_LEN);
            String route = "/projects/" + code + "/code?topic=" + enc(topic);
            for (int i = 0; i < blocks.size(); i++) {
                addItem(out, seenKeys, "code", "code:" + code + ":" + topic,
                        topic + "（源码线索）", blocks.get(i), route, i);
            }
        }
    }

    private void addPageChunks(List<KnowledgeFeedItem> out, Set<String> seenKeys, String code, JsonNode project) {
        JsonNode pages = project.get("frontendPages");
        if (pages == null || !pages.isArray()) {
            return;
        }
        for (JsonNode p : pages) {
            String path = defaultText(text(p, "path"), text(p, "name"));
            if (!StringUtils.hasText(path)) {
                continue;
            }
            String name = defaultText(text(p, "name"), path);
            List<String> apis = new ArrayList<>();
            JsonNode apiArr = p.get("apis");
            if (apiArr != null && apiArr.isArray()) {
                for (JsonNode a : apiArr) {
                    List<String> parts = new ArrayList<>();
                    if (StringUtils.hasText(text(a, "method"))) {
                        parts.add(text(a, "method"));
                    }
                    if (StringUtils.hasText(text(a, "path"))) {
                        parts.add(text(a, "path"));
                    }
                    if (StringUtils.hasText(text(a, "interfaceId"))) {
                        parts.add(text(a, "interfaceId"));
                    }
                    if (!parts.isEmpty()) {
                        apis.add(String.join(" ", parts));
                    }
                }
            }
            String content = "页面路径：" + path + "\n页面名称：" + name
                    + "\n源码文件：" + text(p, "sourceFile")
                    + "\n调用接口：\n" + (apis.isEmpty() ? "未解析到 API 调用" : String.join("\n", apis));
            addItem(out, seenKeys, "page", "page:" + code + ":" + path, name, content,
                    "/projects/" + code + "/architecture", 0);
        }
    }

    private void addFlowChunks(List<KnowledgeFeedItem> out, Set<String> seenKeys, String code,
                               JsonNode project, List<JsonNode> flows) {
        if (project != null) {
            JsonNode chains = project.get("chains");
            if (chains != null && chains.isArray()) {
                for (int i = 0; i < chains.size(); i++) {
                    JsonNode chain = chains.get(i);
                    String id = defaultText(text(chain, "id"), "chain-" + (i + 1));
                    String name = defaultText(text(chain, "name"), id);
                    List<String> lines = new ArrayList<>();
                    addLine(lines, "说明", text(chain, "desc"));
                    List<String> steps = joinList(chain.get("steps"));
                    for (int s = 0; s < steps.size(); s++) {
                        lines.add((s + 1) + ". " + steps.get(s));
                    }
                    addItem(out, seenKeys, "flow", "flow:" + code + ":" + id, name,
                            String.join("\n", lines), "/projects/" + code + "/flows", 0);
                }
            }
        }

        for (JsonNode f : flows) {
            String id = text(f, "id");
            if (!StringUtils.hasText(id) || id.startsWith("flow-group-")
                    || id.startsWith("flow-page-") || id.startsWith("flow-mod-")) {
                continue;
            }
            JsonNode steps = f.get("steps");
            if (steps == null || !steps.isArray() || steps.isEmpty()) {
                continue;
            }
            boolean allMissingInterface = true;
            for (JsonNode s : steps) {
                if (s.isObject() && StringUtils.hasText(text(s, "interfaceId"))) {
                    allMissingInterface = false;
                    break;
                }
            }
            if (allMissingInterface) {
                continue;
            }
            String name = defaultText(text(f, "name"), id);
            List<String> lines = new ArrayList<>();
            addLine(lines, "说明", text(f, "summary"));
            for (JsonNode s : steps) {
                if (s.isTextual()) {
                    lines.add(s.asText());
                } else {
                    String label = text(s, "label");
                    String desc = text(s, "desc");
                    String iface = text(s, "interfaceId");
                    lines.add(label + "：" + desc + (StringUtils.hasText(iface) ? "（接口 " + iface + "）" : ""));
                }
            }
            addItem(out, seenKeys, "flow", "flow:" + code + ":" + id, name,
                    String.join("\n", lines), "/projects/" + code + "/flows", 0);
        }
    }

    private static void addItem(List<KnowledgeFeedItem> out, Set<String> seenKeys, String sourceType, String sourceId,
                                String title, String content, String route, int chunkIndex) {
        String body = content == null ? "" : content.trim();
        if (body.isEmpty()) {
            return;
        }
        String sid = truncate(sourceId, MAX_KEEP_ID_LEN);
        String key = sourceType + "|" + sid + "|" + chunkIndex;
        if (!seenKeys.add(key)) {
            return;
        }
        String safeTitle = truncate(defaultText(title, sid), MAX_TITLE_LEN);
        String safeUrl = truncate(defaultText(route, "/projects"), MAX_ROUTE_LEN);
        out.add(new KnowledgeFeedItem(safeTitle, truncate(body, MAX_CONTENT_LEN), safeUrl));
    }

    /**
     * 把多行文本装进带固定块头的若干块中，每块总长不超过 maxLen；超长单行按定长切片。
     */
    private static List<String> packBlocks(String header, List<String> lines, int maxLen) {
        String h = truncate(header, Math.max(16, maxLen / 3));
        List<String> blocks = new ArrayList<>();
        StringBuilder cur = new StringBuilder(h);
        for (String raw : lines) {
            String line = raw == null ? "" : raw;
            if (line.isEmpty()) {
                continue;
            }
            int pos = 0;
            while (pos < line.length()) {
                int room = maxLen - cur.length() - 1;
                if (room <= 0) {
                    blocks.add(cur.toString());
                    cur = new StringBuilder(h);
                    room = maxLen - h.length() - 1;
                }
                int take = Math.min(room, line.length() - pos);
                cur.append('\n').append(line, pos, pos + take);
                pos += take;
                if (pos < line.length()) {
                    blocks.add(cur.toString());
                    cur = new StringBuilder(h);
                }
            }
        }
        blocks.add(cur.toString());
        return blocks;
    }

    private static boolean arrayContains(JsonNode arr, String value) {
        if (arr == null || !arr.isArray()) {
            return false;
        }
        for (JsonNode el : arr) {
            if (value.equals(el.asText(""))) {
                return true;
            }
        }
        return false;
    }

    private static List<String> joinList(JsonNode arr) {
        List<String> out = new ArrayList<>();
        if (arr != null && arr.isArray()) {
            for (JsonNode el : arr) {
                if (el.isTextual() || el.isNumber()) {
                    out.add(el.asText(""));
                } else if (el.isObject()) {
                    out.add(text(el, "label") + "：" + text(el, "desc"));
                }
            }
        }
        return out;
    }

    private static List<String> firstN(List<String> list, int n) {
        return list.subList(0, Math.min(n, list.size()));
    }

    private static String joinArray(JsonNode arr, String sep) {
        return String.join(sep, joinList(arr));
    }

    private static String joinSummary(JsonNode arr, int maxItems, Function<JsonNode, String> fn) {
        if (arr == null || !arr.isArray()) {
            return "";
        }
        List<String> parts = new ArrayList<>();
        for (JsonNode el : arr) {
            if (parts.size() >= maxItems) {
                break;
            }
            parts.add(fn.apply(el));
        }
        return String.join("\n", parts);
    }

    private static void addLine(List<String> lines, String label, String value) {
        if (StringUtils.hasText(value)) {
            lines.add(label + "：" + value);
        }
    }

    private static String defaultText(String value, String fallback) {
        return StringUtils.hasText(value) ? value : fallback;
    }

    private static String text(JsonNode node, String field) {
        if (node == null) {
            return "";
        }
        JsonNode v = node.path(field);
        return v.isMissingNode() || v.isNull() || v.isContainerNode() ? "" : v.asText("");
    }

    private static String enc(String s) {
        return URLEncoder.encode(s == null ? "" : s, StandardCharsets.UTF_8);
    }

    private static String truncate(String s, int max) {
        if (s == null) {
            return "";
        }
        return s.length() <= max ? s : s.substring(0, max);
    }
}
