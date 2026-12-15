package com.trace.system.enums;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 运维手册分类枚举。
 * <p>
 * 用于区分运维手册所属的场景类别，便于运维人员按类检索。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Getter
@AllArgsConstructor
public enum RunbookCategoryEnum {

    /**
     * 部署类。
     */
    DEPLOY("DEPLOY", "部署"),

    /**
     * 监控类。
     */
    MONITOR("MONITOR", "监控"),

    /**
     * 故障类。
     */
    TROUBLESHOOT("TROUBLESHOOT", "故障"),

    /**
     * 备份类。
     */
    BACKUP("BACKUP", "备份");

    /**
     * 分类编码。
     */
    private final String code;

    /**
     * 分类描述。
     */
    private final String description;
}
