package com.trace.system.enums;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 接口状态枚举。
 * <p>
 * 描述接口档案从设计、开发、发布到废弃的生命周期状态。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Getter
@AllArgsConstructor
public enum InterfaceStatusEnum {

    /**
     * 设计中。
     */
    DESIGNING("DESIGNING", "设计中"),

    /**
     * 开发中。
     */
    DEVELOPING("DEVELOPING", "开发中"),

    /**
     * 已发布。
     */
    PUBLISHED("PUBLISHED", "已发布"),

    /**
     * 已废弃。
     */
    DEPRECATED("DEPRECATED", "已废弃");

    /**
     * 状态编码。
     */
    private final String code;

    /**
     * 状态描述。
     */
    private final String description;
}
