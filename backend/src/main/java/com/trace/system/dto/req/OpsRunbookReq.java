package com.trace.system.dto.req;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.io.Serializable;

/**
 * 运维手册新增与修改请求对象。
 * <p>
 * 用于提交运维手册的标题、分类、内容、严重程度与负责人等信息。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class OpsRunbookReq implements Serializable {

    private static final long serialVersionUID = 1L;

    /**
     * 手册标题，必填。
     */
    @NotBlank(message = "手册标题不能为空")
    @Size(max = 128, message = "手册标题长度不能超过128")
    private String title;

    /**
     * 手册分类，取值参见RunbookCategoryEnum。
     */
    @Size(max = 32, message = "手册分类长度不能超过32")
    private String category;

    /**
     * 手册详细内容，支持长文本。
     */
    private String content;

    /**
     * 严重程度，取值参见SeverityEnum。
     */
    @Size(max = 16, message = "严重程度长度不能超过16")
    private String severity;

    /**
     * 手册负责人。
     */
    @Size(max = 64, message = "负责人长度不能超过64")
    private String owner;
}
