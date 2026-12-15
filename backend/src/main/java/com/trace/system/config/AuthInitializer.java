package com.trace.system.config;

import com.trace.system.service.AuthService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

/**
 * 启动初始化：用户表为空时创建默认管理员账号。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class AuthInitializer implements ApplicationRunner {

    private final AuthService authService;

    @Override
    public void run(ApplicationArguments args) {
        try {
            authService.ensureDefaultAdmin();
        } catch (Exception e) {
            log.warn("初始化默认管理员失败（可能数据库迁移尚未完成）: {}", e.getMessage());
        }
    }
}
