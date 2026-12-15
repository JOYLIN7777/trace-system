package com.trace.system.dto.resp;

import com.fasterxml.jackson.annotation.JsonFormat;
import lombok.Data;

import java.io.Serializable;
import java.time.LocalDateTime;

/**
 * 变更记录响应对象。
 * <p>
 * 在业务字段基础上携带主键与审计信息，供详情与分页列表接口返回。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class ChangeRecordResp implements Serializable {

    private static final long serialVersionUID = 1L;

    /**
     * 主键标识。
     */
    private Long id;

    /**
     * 变更编号。
     */
    private String changeNo;

    /**
     * 变更摘要。
     */
    private String summary;

    /**
     * 变更类型。
     */
    private String changeType;

    /**
     * 变更原因。
     */
    private String reason;

    /**
     * 变更来源。
     */
    private String source;

    /**
     * 变更发起人。
     */
    private String requester;

    /**
     * 变更编写人。
     */
    private String author;

    /**
     * 变更评审人。
     */
    private String reviewer;

    /**
     * 代码提交哈希值。
     */
    private String commitHash;

    /**
     * 代码所在分支名称。
     */
    private String branch;

    /**
     * 受影响的接口清单。
     */
    private String affectedApis;

    /**
     * 是否为破坏性变更。
     */
    private Boolean breaking;

    /**
     * 变更备注说明。
     */
    private String notes;

    /**
     * 变更状态。
     */
    private String status;

    /**
     * 变更发布时间。
     */
    @JsonFormat(pattern = "yyyy-MM-dd HH:mm:ss", timezone = "GMT+8")
    private LocalDateTime deployTime;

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
