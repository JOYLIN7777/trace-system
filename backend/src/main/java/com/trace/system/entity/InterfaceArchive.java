package com.trace.system.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import com.trace.system.common.BaseEntity;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 接口档案实体类。
 * <p>
 * 记录系统对外及对内接口的标识、路径、请求方法、归属模块、调用关系与关联表，
 * 用于接手人员快速掌握接口契约与上下游依赖。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
@EqualsAndHashCode(callSuper = true)
@TableName("interface_archive")
public class InterfaceArchive extends BaseEntity {

    private static final long serialVersionUID = 1L;

    /**
     * 接口标识，如API-AUTH-001。
     */
    private String interfaceId;

    /**
     * 接口名称。
     */
    private String name;

    /**
     * 接口请求路径。
     */
    private String path;

    /**
     * HTTP请求方法，取值参见HttpMethodEnum。
     */
    private String method;

    /**
     * 接口所属业务模块。
     */
    private String module;

    /**
     * 接口功能摘要。
     */
    private String summary;

    /**
     * 接口详细规则说明，包含入参约束与异常约定。
     */
    private String detailRules;

    /**
     * 本接口依赖调用的其他接口清单。
     */
    private String calls;

    /**
     * 调用本接口的上游接口清单。
     */
    private String calledBy;

    /**
     * 接口关联的数据库表清单。
     */
    private String relatedTables;

    /**
     * 接口负责人。
     */
    private String owner;

    /**
     * 接口状态，取值参见InterfaceStatusEnum。
     */
    private String status;
}
