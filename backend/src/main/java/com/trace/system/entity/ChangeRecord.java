package com.trace.system.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import com.trace.system.common.BaseEntity;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.time.LocalDateTime;

/**
 * 变更记录实体类。
 * <p>
 * 记录每次代码或配置变更的编号、类型、原因、提交信息、影响范围与发布状态，
 * 支撑代码与业务变更的全链路追溯。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
@EqualsAndHashCode(callSuper = true)
@TableName("change_record")
public class ChangeRecord extends BaseEntity {

    private static final long serialVersionUID = 1L;

    /**
     * 变更编号，如CHG-20261215-001。
     */
    private String changeNo;

    /**
     * 变更摘要说明。
     */
    private String summary;

    /**
     * 变更类型，取值参见ChangeTypeEnum。
     */
    private String changeType;

    /**
     * 变更原因。
     */
    private String reason;

    /**
     * 变更来源，如需求单号或缺陷单号。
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
     * 变更状态，取值参见ChangeStatusEnum。
     */
    private String status;

    /**
     * 变更发布时间。
     */
    private LocalDateTime deployTime;
}
