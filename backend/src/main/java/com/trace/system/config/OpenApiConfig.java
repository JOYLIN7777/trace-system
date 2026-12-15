package com.trace.system.config;

import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Contact;
import io.swagger.v3.oas.models.info.Info;
import org.springdoc.core.models.GroupedOpenApi;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 接口文档配置类。
 * <p>
 * 基于springdoc-openapi生成OpenAPI规范文档，并聚合/api/v1路径下的全部接口为一个分组，
 * 便于开发人员查阅与联调。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Configuration
public class OpenApiConfig {

    /**
     * 构建系统OpenAPI文档元信息。
     *
     * @return OpenAPI文档对象
     */
    @Bean
    public OpenAPI traceSystemOpenAPI() {
        Contact contact = new Contact()
                .name("追溯系统研发组")
                .email("trace-system@example.com");
        Info info = new Info()
                .title("代码与业务全链路追溯系统接口文档")
                .version("1.0.0")
                .description("提供项目档案、接口档案、变更记录与运维手册的统一管理接口")
                .contact(contact);
        return new OpenAPI().info(info);
    }

    /**
     * 按路径聚合后端接口文档分组。
     *
     * @return 分组接口文档
     */
    @Bean
    public GroupedOpenApi traceApiGroup() {
        return GroupedOpenApi.builder()
                .group("追溯系统接口")
                .pathsToMatch("/api/v1/**")
                .build();
    }
}
