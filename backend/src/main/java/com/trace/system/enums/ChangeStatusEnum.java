package com.trace.system.enums;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 变更记录状态枚举。
 * <p>
 * 描述变更从草稿、待评审、已发布到废弃的流转状态。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Getter
@AllArgsConstructor
public enum ChangeStatusEnum {

    /**
     * 草稿。
     */
    DRAFT("DRAFT", "草稿"),

    /**
     * 待评审。
     */
    REVIEWING("REVIEWING", "待评审"),

    /**
     * 已发布。
     */
    PUBLISHED("PUBLISHED", "已发布"),

    /**
     * 废弃。
     */
    DISCARDED("DISCARDED", "废弃");

    /**
     * 状态编码。
     */
    private final String code;

    /**
     * 状态描述。
     */
    private final String description;
}
