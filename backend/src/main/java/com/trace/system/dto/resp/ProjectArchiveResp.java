package com.trace.system.dto.resp;

import com.fasterxml.jackson.annotation.JsonFormat;
import lombok.Data;

import java.io.Serializable;
import java.time.LocalDateTime;

/**
 * 项目档案响应对象。
 * <p>
 * 在业务字段基础上携带主键与审计信息，供详情与分页列表接口返回。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class ProjectArchiveResp implements Serializable {

    private static final long serialVersionUID = 1L;

    /**
     * 主键标识。
     */
    private Long id;

    /**
     * 项目编码。
     */
    private String projectCode;

    /**
     * 项目名称。
     */
    private String projectName;

    /**
     * 项目技术栈描述。
     */
    private String techStack;

    /**
     * 项目模块数量。
     */
    private Integer moduleCount;

    /**
     * 项目负责人。
     */
    private String owner;

    /**
     * 项目状态。
     */
    private String status;

    /**
     * 项目描述与备注。
     */
    private String description;

    /**
     * 乐观锁版本号。
     */
    private Integer version;

    /**
     * 创建时间。
     */
    @JsonFormat(pattern = "yyyy-MM-dd HH:mm:ss", timezone = "GMT+8")
    private LocalDateTime createTime;

    /**
     * 更新时间。
     */
    @JsonFormat(pattern = "yyyy-MM-dd HH:mm:ss", timezone = "GMT+8")
    private LocalDateTime updateTime;

    /**
     * 创建人。
     */
    private String createBy;

    /**
     * 更新人。
     */
    private String updateBy;
}
