package com.trace.system.dto.db;

import lombok.Data;

/**
 * 数据库巡检请求：由前端从项目配置文件（application*.yml / properties）解析出的数据源信息。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class DbInspectReq {

    /**
     * JDBC 连接串，仅支持 jdbc:postgresql: 与 jdbc:mysql:。
     */
    private String url;

    /**
     * 数据库用户名。
     */
    private String username;

    /**
     * 数据库密码。
     */
    private String password;

    /**
     * 指定 schema（可选；PostgreSQL 默认 public，MySQL 默认当前库）。
     */
    private String schema;
}
