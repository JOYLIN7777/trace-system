package com.trace.system.dto.db;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 数据库巡检结果：连接成功返回表清单，失败返回错误原因（不抛异常，便于前端自动回退源码推断）。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class DbInspectResp {

    /**
     * 是否连接并读取成功。
     */
    private boolean ok;

    /**
     * 数据库类型：postgresql / mysql。
     */
    private String dbType;

    /**
     * 实际连接的数据库名。
     */
    private String dbName;

    /**
     * 实际连接的主机（Docker 内访问宿主机时可能为 host.docker.internal）。
     */
    private String host;

    /**
     * 表清单。
     */
    private List<DbTableInfo> tables = new ArrayList<>();

    /**
     * 失败原因（ok=false 时有值）。
     */
    private String error;

    /**
     * 耗时（毫秒）。
     */
    private long latencyMs;
}
