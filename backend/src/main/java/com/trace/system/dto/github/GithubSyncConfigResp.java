package com.trace.system.dto.github;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * GitHub 同步配置对外视图：只返回 Token 掩码，不下发明文。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class GithubSyncConfigResp {

    private String projectCode;
    private String repo;
    private String branch;
    private Boolean enabled;
    /** 是否配置了 Token（配置级或服务端环境变量） */
    private Boolean hasToken;
    private String tokenMasked;
    private String lastCommitSha;
    private Long lastSyncAt;
    private String lastSyncStatus;
    private String lastSyncMessage;
}
