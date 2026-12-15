package com.trace.system.dto.resp;

import com.fasterxml.jackson.annotation.JsonFormat;
import lombok.Data;

import java.io.Serializable;
import java.time.LocalDateTime;

/**
 * 接口档案响应对象。
 * <p>
 * 在业务字段基础上携带主键与审计信息，供详情与分页列表接口返回。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class InterfaceArchiveResp implements Serializable {

    private static final long serialVersionUID = 1L;

    /**
     * 主键标识。
     */
    private Long id;

    /**
     * 接口标识。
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
     * HTTP请求方法。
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
     * 接口详细规则说明。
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
     * 接口状态。
     */
    private String status;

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
