package com.trace.system.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * 登录鉴权配置。
 * <p>
 * 通过环境变量配置签名密钥、令牌有效期与首次启动时的默认管理员密码。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
@Component
@ConfigurationProperties(prefix = "trace.auth")
public class AuthProperties {

    /**
     * 令牌签名密钥（生产环境务必通过 AUTH_SECRET 覆盖）。
     */
    private String secret = "trace-system-default-secret-change-me-in-prod-2026";

    /**
     * 令牌有效期（小时）。
     */
    private Integer tokenTtlHours = 72;

    /**
     * 首次启动初始化管理员账号的默认密码（仅当用户表为空时生效）。
     */
    private String defaultAdminPassword = "admin123";
}
