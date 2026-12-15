package com.trace.system.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import com.trace.system.common.BaseEntity;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 项目档案实体类。
 * <p>
 * 记录项目的基本信息、技术栈构成、模块数量、负责人与生命周期状态，
 * 是接手人员快速了解项目全貌的核心档案。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
@EqualsAndHashCode(callSuper = true)
@TableName("project_archive")
public class ProjectArchive extends BaseEntity {

    private static final long serialVersionUID = 1L;

    /**
     * 项目编码，全局唯一，如PROJ-TRACE-001。
     */
    private String projectCode;

    /**
     * 项目名称。
     */
    private String projectName;

    /**
     * 项目技术栈描述，以文本形式记录框架与中间件组合。
     */
    private String techStack;

    /**
     * 项目包含的模块数量。
     */
    private Integer moduleCount;

    /**
     * 项目负责人。
     */
    private String owner;

    /**
     * 项目状态，取值参见ProjectStatusEnum。
     */
    private String status;

    /**
     * 项目描述与备注说明。
     */
    private String description;
}
