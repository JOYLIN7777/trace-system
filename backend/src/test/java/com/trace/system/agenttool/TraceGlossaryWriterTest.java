package com.trace.system.agenttool;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.dto.sync.UserDataItem;
import com.trace.system.dto.sync.UserDataSaveReq;
import com.trace.system.exception.BusinessException;
import com.trace.system.service.ProjectArchiveStore;
import com.trace.system.service.ProjectKnowledgeFeedService;
import com.trace.system.service.ToolPermissionRegistry;
import com.trace.system.service.UserDataService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 术语写入单测：项目上下文锁定、默认含义、重复校验、改名/改含义、平台知识库同步。
 */
class TraceGlossaryWriterTest {

    private static final String PROJECTS_JSON = """
            [
              {"projectCode": "agent-platform", "projectName": "平台", "glossary": []},
              {"projectCode": "water-kb-rag", "projectName": "水利知识库", "glossary": [{"term": "Admin", "meaning": "管理模块"}]}
            ]
            """;

    private ObjectMapper objectMapper;
    private UserDataService userDataService;
    private ProjectArchiveStore archiveStore;
    private ProjectKnowledgeFeedService feedService;
    private TraceGlossaryWriter writer;

    @BeforeEach
    void setUp() {
        objectMapper = new ObjectMapper();
        userDataService = mock(UserDataService.class);
        archiveStore = mock(ProjectArchiveStore.class);
        feedService = mock(ProjectKnowledgeFeedService.class);
        when(userDataService.get(ProjectArchiveStore.PROJECTS_KEY))
                .thenReturn(new UserDataItem(ProjectArchiveStore.PROJECTS_KEY, PROJECTS_JSON, 100L));
        writer = new TraceGlossaryWriter(archiveStore, userDataService, objectMapper, feedService);
    }

    @Test
    void should_add_term_with_default_meaning_and_sync_knowledge() throws Exception {
        var result = writer.addTerm(read("{\"term\":\"防洪\"}"), "agent-platform");

        assertThat(result.get("ok")).isEqualTo(true);
        assertThat(result.get("action")).isEqualTo("added");
        assertThat(result.get("term")).isEqualTo("防洪");
        assertThat(result.get("meaning")).isEqualTo("待补充");
        assertThat(result.get("glossaryCount")).isEqualTo(1);
        assertThat(result.get("knowledgeSyncScheduled")).isEqualTo(true);
        verify(feedService, timeout(3000)).syncProject("agent-platform");
        verify(archiveStore).invalidateCache();

        ArgumentCaptor<UserDataSaveReq> captor = ArgumentCaptor.forClass(UserDataSaveReq.class);
        verify(userDataService).save(eq(ProjectArchiveStore.PROJECTS_KEY), captor.capture());
        assertThat(captor.getValue().getUpdatedAt()).isGreaterThan(100L);
        JsonNode saved = objectMapper.readTree(captor.getValue().getPayload());
        JsonNode added = saved.get(0).get("glossary").get(0);
        assertThat(added.get("term").asText()).isEqualTo("防洪");
        assertThat(added.get("meaning").asText()).isEqualTo("待补充");
        // 其他项目不受影响
        assertThat(saved.get(1).get("glossary").size()).isEqualTo(1);
    }

    @Test
    void should_reject_duplicate_term_ignoring_case() {
        assertThatThrownBy(() -> writer.addTerm(read("{\"term\":\"admin\",\"meaning\":\"重复\"}"), "water-kb-rag"))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("术语已存在：admin");
    }

    @Test
    void should_update_meaning_and_rename_term() throws Exception {
        var result = writer.updateTerm(read("{\"term\":\"Admin\",\"newTerm\":\"管理端\",\"meaning\":\"后台管理模块\"}"), "water-kb-rag");

        assertThat(result.get("action")).isEqualTo("updated");
        assertThat(result.get("term")).isEqualTo("管理端");
        assertThat(result.get("previousTerm")).isEqualTo("Admin");
        assertThat(result.get("meaning")).isEqualTo("后台管理模块");
        ArgumentCaptor<UserDataSaveReq> captor = ArgumentCaptor.forClass(UserDataSaveReq.class);
        verify(userDataService).save(eq(ProjectArchiveStore.PROJECTS_KEY), captor.capture());
        JsonNode saved = objectMapper.readTree(captor.getValue().getPayload());
        JsonNode entry = saved.get(1).get("glossary").get(0);
        assertThat(entry.get("term").asText()).isEqualTo("管理端");
        assertThat(entry.get("meaning").asText()).isEqualTo("后台管理模块");
        verify(feedService, timeout(3000)).syncProject("water-kb-rag");
    }

    @Test
    void should_reject_missing_context_or_unknown_term_or_project() {
        assertThatThrownBy(() -> writer.addTerm(read("{\"term\":\"防洪\"}"), null))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("缺少项目上下文");
        assertThatThrownBy(() -> writer.addTerm(read("{\"term\":\"防洪\"}"), "no-such-project"))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("项目档案不存在");
        assertThatThrownBy(() -> writer.updateTerm(read("{\"term\":\"不存在\",\"meaning\":\"x\"}"), "agent-platform"))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("未找到术语");
        assertThatThrownBy(() -> writer.updateTerm(read("{\"term\":\"Admin\"}"), "water-kb-rag"))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("请至少提供");
    }

    @Test
    void should_keep_saved_when_knowledge_sync_fails() {
        doThrow(new BusinessException("platform down")).when(feedService).syncProject("agent-platform");

        var result = writer.addTerm(read("{\"term\":\"防洪\",\"meaning\":\"防止洪水灾害\"}"), "agent-platform");

        assertThat(result.get("ok")).isEqualTo(true);
        assertThat(result.get("knowledgeSyncScheduled")).isEqualTo(true);
        verify(userDataService).save(eq(ProjectArchiveStore.PROJECTS_KEY), any());
    }

    @Test
    void should_register_commit_lookup_for_all_roles_and_glossary_writes_for_admin_only() {
        assertThat(ToolPermissionRegistry.isAllowed("trace_get_commit_detail", "user")).isTrue();
        assertThat(ToolPermissionRegistry.isAllowed("trace_add_glossary_term", "user")).isFalse();
        assertThat(ToolPermissionRegistry.isAllowed("trace_update_glossary_term", "user")).isFalse();
        assertThat(ToolPermissionRegistry.isAllowed("trace_add_glossary_term", "admin")).isTrue();
        assertThat(ToolPermissionRegistry.isAllowed("trace_update_glossary_term", "admin")).isTrue();
        assertThat(ToolPermissionRegistry.all())
                .anySatisfy(p -> {
                    assertThat(p.name()).isEqualTo("trace_add_glossary_term");
                    assertThat(p.write()).isTrue();
                });
    }

    private JsonNode read(String json) {
        try {
            return objectMapper.readTree(json);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
