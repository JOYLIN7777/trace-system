package com.trace.system.service;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * GitHub 定时轮询：按 trace.github.poll-delay-ms 周期检查所有已启用的项目配置。
 * <p>
 * 首次启动延迟 trace.github.poll-initial-delay-ms，避免应用刚启动就打 GitHub 接口。
 * 具体去重、写库与日志全部复用 GithubSyncService.pollAll()。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class GithubPollTask {

    private final GithubSyncService githubSyncService;

    @Scheduled(initialDelayString = "${trace.github.poll-initial-delay-ms:60000}",
            fixedDelayString = "${trace.github.poll-delay-ms:600000}")
    public void poll() {
        try {
            githubSyncService.pollAll();
        } catch (Exception e) {
            log.warn("GitHub 定时轮询异常：{}", e.getMessage());
        }
    }
}
