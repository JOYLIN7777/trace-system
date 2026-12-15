package com.trace.system.dto.req;

import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 接口档案分页查询请求对象。
 * <p>
 * 在通用分页参数基础上提供接口标识、名称、模块、请求方法与状态的筛选条件。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class InterfaceArchiveQueryReq extends PageQuery {

    private static final long serialVersionUID = 1L;

    /**
     * 接口标识关键字，模糊匹配。
     */
    private String interfaceId;

    /**
     * 接口名称关键字，模糊匹配。
     */
    private String name;

    /**
     * 业务模块，精确匹配。
     */
    private String module;

    /**
     * HTTP请求方法，精确匹配。
     */
    private String method;

    /**
     * 接口状态，精确匹配。
     */
    private String status;
}
