package com.trace.system;

import org.mybatis.spring.annotation.MapperScan;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * 代码与业务全链路追溯系统后端服务启动入口。
 * <p>
 * 该应用负责对外提供项目档案、接口档案、变更记录与运维手册的统一管理能力，
 * 通过扫描com.trace.system.mapper包下的Mapper接口完成持久层装配。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@SpringBootApplication
@EnableScheduling
@MapperScan("com.trace.system.mapper")
public class TraceSystemApplication {

    /**
     * 应用启动主方法。
     *
     * @param args 命令行启动参数
     */
    public static void main(String[] args) {
        SpringApplication.run(TraceSystemApplication.class, args);
    }
}
