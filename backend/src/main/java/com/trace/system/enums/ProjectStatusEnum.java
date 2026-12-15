package com.trace.system.enums;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 项目状态枚举。
 * <p>
 * 描述项目从规划、研发、上线到归档的完整生命周期状态。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Getter
@AllArgsConstructor
public enum ProjectStatusEnum {

    /**
     * 规划中。
     */
    PLANNING("PLANNING", "规划中"),

    /**
     * 进行中。
     */
    IN_PROGRESS("IN_PROGRESS", "进行中"),

    /**
     * 已上线。
     */
    ONLINE("ONLINE", "已上线"),

    /**
     * 已暂停。
     */
    SUSPENDED("SUSPENDED", "已暂停"),

    /**
     * 已归档。
     */
    ARCHIVED("ARCHIVED", "已归档");

    /**
     * 状态编码。
     */
    private final String code;

    /**
     * 状态描述。
     */
    private final String description;
}
