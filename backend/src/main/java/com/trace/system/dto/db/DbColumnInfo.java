package com.trace.system.dto.db;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * 数据库字段信息（名称、类型、描述、是否主键/可空）。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class DbColumnInfo {

    /** 字段名。 */
    private String name;

    /** 字段类型（含长度/精度，如 varchar(64)、numeric(10,2)）。 */
    private String type;

    /** 字段注释/描述。 */
    private String comment;

    /** 是否主键。 */
    private boolean primaryKey;

    /** 是否允许为空。 */
    private boolean nullable;
}
