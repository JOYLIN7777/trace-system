package com.trace.system.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import com.trace.system.common.BaseEntity;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 运维手册实体类。
 * <p>
 * 记录部署、监控、故障、备份等运维场景的操作手册内容、严重程度与负责人，
 * 便于运维人员在接手与应急处置时快速查阅。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
@EqualsAndHashCode(callSuper = true)
@TableName("ops_runbook")
public class OpsRunbook extends BaseEntity {

    private static final long serialVersionUID = 1L;

    /**
     * 手册标题。
     */
    private String title;

    /**
     * 手册分类，取值参见RunbookCategoryEnum。
     */
    private String category;

    /**
     * 手册详细内容，支持长文本。
     */
    private String content;

    /**
     * 严重程度，取值参见SeverityEnum。
     */
    private String severity;

    /**
     * 手册负责人。
     */
    private String owner;
}
