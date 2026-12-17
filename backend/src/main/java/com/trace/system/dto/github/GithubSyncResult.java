package com.trace.system.dto.github;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;
import java.util.Map;

/**
 * 一次 GitHub 增量同步的结果。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class GithubSyncResult {

    private String projectCode;
    private int newCommits;
    private int totalChanges;
    private String message;
    /** 本次新增的变更编号与标题，供界面直接展示 */
    private List<Map<String, String>> added;
}
