package com.trace.system.dto.db;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * 数据库表信息（表名、注释、字段数）。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class DbTableInfo {

    /**
     * 表名。
     */
    private String name;

    /**
     * 表注释（无注释时为空串）。
     */
    private String comment;

    /**
     * 字段数量。
     */
    private Integer columns;

    /**
     * 字段明细（名称 / 类型 / 描述 / 主键 / 可空）。
     */
    private List<DbColumnInfo> fields;
}
