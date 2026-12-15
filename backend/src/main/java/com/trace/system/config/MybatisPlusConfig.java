package com.trace.system.config;

import com.baomidou.mybatisplus.annotation.DbType;
import com.baomidou.mybatisplus.extension.plugins.MybatisPlusInterceptor;
import com.baomidou.mybatisplus.extension.plugins.inner.OptimisticLockerInnerInterceptor;
import com.baomidou.mybatisplus.extension.plugins.inner.PaginationInnerInterceptor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * MyBatis-Plus全局插件配置类。
 * <p>
 * 注册PostgreSQL分页插件与乐观锁插件，使分页查询与版本号并发控制对所有Mapper生效。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Configuration
public class MybatisPlusConfig {

    /**
     * 构建并注册MyBatis-Plus插件链。
     *
     * @return 包含分页与乐观锁插件的拦截器
     */
    @Bean
    public MybatisPlusInterceptor mybatisPlusInterceptor() {
        MybatisPlusInterceptor interceptor = new MybatisPlusInterceptor();
        interceptor.addInnerInterceptor(new PaginationInnerInterceptor(DbType.POSTGRE_SQL));
        interceptor.addInnerInterceptor(new OptimisticLockerInnerInterceptor());
        return interceptor;
    }
}
