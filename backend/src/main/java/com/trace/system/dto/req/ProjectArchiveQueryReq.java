package com.trace.system.dto.req;

import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 项目档案分页查询请求对象。
 * <p>
 * 在通用分页参数基础上提供项目编码、项目名称、负责人与状态的模糊筛选条件。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class ProjectArchiveQueryReq extends PageQuery {

    private static final long serialVersionUID = 1L;

    /**
     * 项目编码关键字，模糊匹配。
     */
    private String projectCode;

    /**
     * 项目名称关键字，模糊匹配。
     */
    private String projectName;

    /**
     * 项目负责人关键字，模糊匹配。
     */
    private String owner;

    /**
     * 项目状态，精确匹配。
     */
    private String status;
}
