package com.trace.system.dto.req;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.io.Serializable;

/**
 * 项目档案新增与修改请求对象。
 * <p>
 * 新增与修改共用该对象，主键id由路径参数传递，请求体中仅需提交业务字段。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class ProjectArchiveReq implements Serializable {

    private static final long serialVersionUID = 1L;

    /**
     * 项目编码，全局唯一且必填。
     */
    @NotBlank(message = "项目编码不能为空")
    @Size(max = 64, message = "项目编码长度不能超过64")
    private String projectCode;

    /**
     * 项目名称，必填。
     */
    @NotBlank(message = "项目名称不能为空")
    @Size(max = 128, message = "项目名称长度不能超过128")
    private String projectName;

    /**
     * 项目技术栈描述。
     */
    @Size(max = 2000, message = "技术栈描述长度不能超过2000")
    private String techStack;

    /**
     * 项目模块数量，不能为负数。
     */
    @Min(value = 0, message = "模块数量不能为负数")
    private Integer moduleCount;

    /**
     * 项目负责人。
     */
    @Size(max = 64, message = "负责人长度不能超过64")
    private String owner;

    /**
     * 项目状态，取值参见ProjectStatusEnum。
     */
    @Size(max = 32, message = "状态长度不能超过32")
    private String status;

    /**
     * 项目描述与备注。
     */
    @Size(max = 2000, message = "项目描述长度不能超过2000")
    private String description;
}
