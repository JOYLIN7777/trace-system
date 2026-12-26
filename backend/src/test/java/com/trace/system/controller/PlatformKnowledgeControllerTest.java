package com.trace.system.controller;

import com.trace.system.service.ProjectKnowledgeFeedService;
import org.junit.jupiter.api.Test;

import java.util.LinkedHashMap;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class PlatformKnowledgeControllerTest {

    @Test
    void should_delegate_three_kb_endpoints_to_feed_service() {
        ProjectKnowledgeFeedService feed = mock(ProjectKnowledgeFeedService.class);
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("chunks", 161);
        when(feed.syncProject("agent-platform")).thenReturn(p);
        Map<String, Object> all = new LinkedHashMap<>();
        all.put("succeeded", 4);
        when(feed.syncAll()).thenReturn(all);
        Map<String, Object> cleared = new LinkedHashMap<>();
        cleared.put("chunks", 0);
        when(feed.clearProject("agent-platform")).thenReturn(cleared);

        PlatformKnowledgeController c = new PlatformKnowledgeController(feed);
        assertThat(c.syncProject("agent-platform").getData().get("chunks")).isEqualTo(161);
        assertThat(c.syncAll().getData().get("succeeded")).isEqualTo(4);
        assertThat(c.clearProject("agent-platform").getData().get("chunks")).isEqualTo(0);
        verify(feed).syncProject("agent-platform");
        verify(feed).syncAll();
        verify(feed).clearProject("agent-platform");
    }
}
