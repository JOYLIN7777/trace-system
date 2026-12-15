package com.trace.system.enums;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 变更类型枚举。
 * <p>
 * 描述变更记录所归属的变更类别，用于统计与检索分析。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Getter
@AllArgsConstructor
public enum ChangeTypeEnum {

    /**
     * 新增。
     */
    ADD("ADD", "新增"),

    /**
     * 修改。
     */
    MODIFY("MODIFY", "修改"),

    /**
     * 删除。
     */
    DELETE("DELETE", "删除"),

    /**
     * 缺陷修复。
     */
    FIX("FIX", "缺陷修复"),

    /**
     * 配置变更。
     */
    CONFIG("CONFIG", "配置变更");

    /**
     * 类型编码。
     */
    private final String code;

    /**
     * 类型描述。
     */
    private final String description;
}
