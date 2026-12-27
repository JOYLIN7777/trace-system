package com.trace.system.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.trace.system.dto.sync.UserDataItem;
import com.trace.system.entity.GithubSyncConfig;
import com.trace.system.exception.BusinessException;
import com.trace.system.exception.GithubRateLimitException;
import com.trace.system.mapper.GithubSyncMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * 提交详情查询单测：按文件过滤真实 diff、无匹配文件返回可用文件清单、未配置仓库明确报错。
 */
class GithubSyncCommitDetailTest {

    private final ObjectMapper objectMapper = new ObjectMapper();
    private GithubSyncMapper mapper;
    private GithubClient githubClient;
    private UserDataService userDataService;
    private GithubSyncService service;

    @BeforeEach
    void setUp() {
        mapper = mock(GithubSyncMapper.class);
        githubClient = mock(GithubClient.class);
        SecretCipher cipher = mock(SecretCipher.class);
        userDataService = mock(UserDataService.class);
        GithubSyncConfig config = new GithubSyncConfig();
        config.setProjectCode("water-kb-rag");
        config.setRepo("JOYLIN7777/water-kb-rag");
        config.setEnabled(true);
        when(mapper.selectByProject("water-kb-rag")).thenReturn(config);
        service = new GithubSyncService(mapper, githubClient, cipher, userDataService, objectMapper);
    }

    @Test
    void should_filter_file_and_return_real_patch_lines() throws Exception {
        when(githubClient.commitDetail("JOYLIN7777/water-kb-rag", "3a4e1cb", ""))
                .thenReturn(detailWithReadme());

        Map<String, Object> result = service.commitDetail("water-kb-rag", "3a4e1cb", "README.md");

        assertThat(result.get("repo")).isEqualTo("JOYLIN7777/water-kb-rag");
        assertThat(result.get("commit")).isEqualTo("3a4e1cb");
        assertThat(result.get("message")).isEqualTo("docs: 重构README规范");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> files = (List<Map<String, Object>>) result.get("files");
        assertThat(files).hasSize(1);
        assertThat(files.get(0).get("filename")).isEqualTo("README.md");
        assertThat(files.get(0).get("patch").toString()).contains("-旧说明").contains("+新说明");
        assertThat(result.get("fileCount")).isEqualTo(1);
        assertThat(result.get("totalFiles")).isEqualTo(2);
    }

    @Test
    void should_return_available_files_when_filter_matches_nothing() throws Exception {
        when(githubClient.commitDetail("JOYLIN7777/water-kb-rag", "3a4e1cb", ""))
                .thenReturn(detailWithReadme());

        Map<String, Object> result = service.commitDetail("water-kb-rag", "3a4e1cb", "NOT_FOUND.md");

        assertThat(result.get("fileCount")).isEqualTo(0);
        assertThat(result.get("message").toString()).contains("未找到匹配文件");
        assertThat(String.valueOf(result.get("availableFiles"))).contains("src/Main.java", "README.md");
    }

    @Test
    void should_fallback_to_local_synced_diff_when_github_rate_limited() {
        when(githubClient.commitDetail("JOYLIN7777/water-kb-rag", "3a4e1cb", ""))
                .thenThrow(new GithubRateLimitException(System.currentTimeMillis() + 60_000, "GitHub 限流"));
        String archiveJson = """
                {
                  "water-kb-rag": {
                    "changes": [
                      {
                        "changeNo": "CHG-3a4e1cb", "commitHash": "3a4e1cb", "summary": "docs: 重构README规范",
                        "author": "JOYLIN7777", "createdAt": "2026-12-22T07:42:58",
                        "changedFiles": ["README.md"],
                        "diff": "diff --git a/README.md b/README.md\\n--- a/README.md\\n+++ b/README.md\\n@@ -1,2 +1,2 @@\\n-旧说明\\n+新说明\\n"
                      }
                    ]
                  }
                }
                """;
        when(userDataService.get("trace-user-archives")).thenReturn(new UserDataItem("trace-user-archives", archiveJson, 1L));

        Map<String, Object> result = service.commitDetail("water-kb-rag", "3a4e1cb", "README.md");

        assertThat(result.get("degraded")).isEqualTo(true);
        assertThat(result.get("message")).isEqualTo("docs: 重构README规范");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> files = (List<Map<String, Object>>) result.get("files");
        assertThat(files).hasSize(1);
        assertThat(files.get(0).get("patch").toString()).contains("-旧说明").contains("+新说明");
    }

    @Test
    void should_reject_missing_commit_or_unconfigured_repo() {
        assertThatThrownBy(() -> service.commitDetail("water-kb-rag", " ", null))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("commit 不能为空");
        when(mapper.selectByProject("water-kb-rag")).thenReturn(null);
        assertThatThrownBy(() -> service.commitDetail("water-kb-rag", "3a4e1cb", null))
                .isInstanceOf(BusinessException.class)
                .hasMessageContaining("尚未配置 GitHub 仓库");
    }

    private JsonNode detailWithReadme() throws Exception {
        return objectMapper.readTree("""
                {
                  "sha": "3a4e1cbfae1c0dd07e4481839c1155ef89b0d8ec",
                  "html_url": "https://github.com/JOYLIN7777/water-kb-rag/commit/3a4e1cb",
                  "author": {"login": "JOYLIN7777"},
                  "commit": {
                    "author": {"name": "JOYLIN7777", "date": "2026-12-22T07:42:58Z"},
                    "message": "docs: 重构README规范"
                  },
                  "stats": {"additions": 12, "deletions": 4, "total": 16},
                  "files": [
                    {"filename": "src/Main.java", "status": "modified", "additions": 2, "deletions": 1, "changes": 3, "patch": "@@ -1,2 +1,3 @@"},
                    {"filename": "README.md", "status": "modified", "additions": 10, "deletions": 3, "changes": 13, "patch": "@@ -1,3 +1,10 @@\\n-旧说明\\n+新说明"}
                  ]
                }
                """);
    }
}
