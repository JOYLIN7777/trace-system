package com.trace.system.config;

import com.trace.system.security.AuthInterceptor;
import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * 登录鉴权拦截规则配置。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Configuration
@RequiredArgsConstructor
public class AuthWebConfig implements WebMvcConfigurer {

    private final AuthInterceptor authInterceptor;

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(authInterceptor)
                .addPathPatterns("/api/**")
                .excludePathPatterns(
                        "/api/v1/auth/login",
                        "/api/v1/auth/status",
                        // 平台内部检索端点：改由服务间HMAC签名鉴权（InternalServiceSigner），不走用户登录令牌
                        "/api/internal/**");
    }
}
