package com.trace.system.dto.github;

import lombok.Data;

/**
 * 保存 GitHub 同步配置的请求。token 留空表示保留原 Token。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class GithubSyncConfigReq {

    private String repo;

    private String branch;

    private String token;

    private Boolean enabled;
}
