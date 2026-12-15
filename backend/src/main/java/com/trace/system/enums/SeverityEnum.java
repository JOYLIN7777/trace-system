package com.trace.system.enums;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 严重程度枚举。
 * <p>
 * 用于标识运维手册或故障场景的严重程度等级，数值越小级别越高。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Getter
@AllArgsConstructor
public enum SeverityEnum {

    /**
     * 最高级别，核心业务中断。
     */
    P0("P0", "致命"),

    /**
     * 高级别，核心功能受损。
     */
    P1("P1", "严重"),

    /**
     * 中级别，部分功能受影响。
     */
    P2("P2", "一般"),

    /**
     * 低级别，体验性问题。
     */
    P3("P3", "轻微");

    /**
     * 等级编码。
     */
    private final String code;

    /**
     * 等级描述。
     */
    private final String description;
}
