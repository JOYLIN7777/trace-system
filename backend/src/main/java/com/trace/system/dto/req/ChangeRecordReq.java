package com.trace.system.dto.req;

import com.fasterxml.jackson.annotation.JsonFormat;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.io.Serializable;
import java.time.LocalDateTime;

/**
 * 变更记录新增与修改请求对象。
 * <p>
 * 用于提交变更编号、类型、提交信息、影响范围与发布状态等追溯信息。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class ChangeRecordReq implements Serializable {

    private static final long serialVersionUID = 1L;

    /**
     * 变更编号，全局唯一且必填。
     */
    @NotBlank(message = "变更编号不能为空")
    @Size(max = 64, message = "变更编号长度不能超过64")
    private String changeNo;

    /**
     * 变更摘要，必填。
     */
    @NotBlank(message = "变更摘要不能为空")
    @Size(max = 512, message = "变更摘要长度不能超过512")
    private String summary;

    /**
     * 变更类型，取值参见ChangeTypeEnum。
     */
    @Size(max = 32, message = "变更类型长度不能超过32")
    private String changeType;

    /**
     * 变更原因。
     */
    private String reason;

    /**
     * 变更来源，如需求单号或缺陷单号。
     */
    @Size(max = 128, message = "变更来源长度不能超过128")
    private String source;

    /**
     * 变更发起人。
     */
    @Size(max = 64, message = "变更发起人长度不能超过64")
    private String requester;

    /**
     * 变更编写人。
     */
    @Size(max = 64, message = "变更编写人长度不能超过64")
    private String author;

    /**
     * 变更评审人。
     */
    @Size(max = 64, message = "变更评审人长度不能超过64")
    private String reviewer;

    /**
     * 代码提交哈希值。
     */
    @Size(max = 64, message = "提交哈希长度不能超过64")
    private String commitHash;

    /**
     * 代码所在分支名称。
     */
    @Size(max = 128, message = "分支名称长度不能超过128")
    private String branch;

    /**
     * 受影响的接口清单。
     */
    private String affectedApis;

    /**
     * 是否为破坏性变更，为空时按否处理。
     */
    private Boolean breaking;

    /**
     * 变更备注说明。
     */
    private String notes;

    /**
     * 变更状态，取值参见ChangeStatusEnum。
     */
    @Size(max = 32, message = "变更状态长度不能超过32")
    private String status;

    /**
     * 变更发布时间，格式为yyyy-MM-dd HH:mm:ss。
     */
    @JsonFormat(pattern = "yyyy-MM-dd HH:mm:ss", timezone = "GMT+8")
    private LocalDateTime deployTime;
}
