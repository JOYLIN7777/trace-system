package com.trace.system.entity;

import lombok.Data;

/**
 * GitHub 增量同步配置实体。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class GithubSyncConfig {

    private Long id;
    private String projectCode;
    private String repo;
    private String branch;
    private String tokenEnc;
    private Boolean enabled;
    private String lastCommitSha;
    private Long lastSyncAt;
    private String lastSyncStatus;
    private String lastSyncMessage;
    private Long updateTime;
}
