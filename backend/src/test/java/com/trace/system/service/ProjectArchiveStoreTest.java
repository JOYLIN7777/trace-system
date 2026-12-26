package com.trace.system.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.dto.sync.UserDataItem;
import com.trace.system.mapper.UserDataStoreMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * ProjectArchiveStore 单测：验证按项目分桶读取、跨桶聚合与短期缓存，不依赖数据库。
 */
class ProjectArchiveStoreTest {

    private UserDataStoreMapper mapper;
    private ObjectMapper objectMapper;
    private ProjectArchiveStore store;

    @BeforeEach
    void setUp() {
        mapper = mock(UserDataStoreMapper.class);
        objectMapper = new ObjectMapper();
        store = new ProjectArchiveStore(mapper, objectMapper);
    }

    @Test
    void should_read_only_requested_project_bucket_and_aggregate_when_blank() {
        when(mapper.selectByKey("trace-user-archives")).thenReturn(new UserDataItem("trace-user-archives",
                "{\"pa\":{\"interfaces\":[{\"interfaceId\":\"A-1\"}],\"changes\":[{\"changeNo\":\"C-1\"}]},"
                        + "\"pb\":{\"interfaces\":[{\"interfaceId\":\"B-1\"}],\"changes\":[{\"changeNo\":\"C-2\"}]}}",
                1L));

        assertThat(store.interfaces("pa")).hasSize(1);
        assertThat(store.interfaces("pa").get(0).path("interfaceId").asText()).isEqualTo("A-1");
        assertThat(store.interfaces("missing")).isEmpty();
        assertThat(store.interfaces(null)).hasSize(2);
        assertThat(store.changes("")).hasSize(2);
        assertThat(store.runbooks("pa")).isEmpty();
    }

    @Test
    void should_find_project_and_return_null_when_missing_and_cache_reads() {
        when(mapper.selectByKey("trace-user-projects")).thenReturn(new UserDataItem("trace-user-projects",
                "[{\"projectCode\":\"pa\",\"projectName\":\"项目A\"}]", 1L));

        JsonNode found = store.project("pa");
        assertThat(found).isNotNull();
        assertThat(found.path("projectName").asText()).isEqualTo("项目A");
        assertThat(store.project("not-exist")).isNull();
        assertThat(store.project(null)).isNull();
        assertThat(store.projects()).hasSize(1);

        verify(mapper, times(1)).selectByKey("trace-user-projects");
    }

    @Test
    void should_tolerate_missing_or_invalid_payload() {
        when(mapper.selectByKey("trace-user-archives")).thenReturn(null);
        assertThat(store.interfaces("pa")).isEmpty();

        ProjectArchiveStore store2 = new ProjectArchiveStore(mapper, objectMapper);
        when(mapper.selectByKey("trace-user-archives")).thenReturn(new UserDataItem("trace-user-archives", "{bad-json", 1L));
        List<JsonNode> result = store2.interfaces("pa");
        assertThat(result).isNotNull().isEmpty();
    }
}
