package com.trace.system.enums;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * HTTP请求方法枚举。
 * <p>
 * 用于约束接口档案中记录的标准HTTP请求方法。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Getter
@AllArgsConstructor
public enum HttpMethodEnum {

    /**
     * 查询请求。
     */
    GET("GET", "查询"),

    /**
     * 新增请求。
     */
    POST("POST", "新增"),

    /**
     * 全量更新请求。
     */
    PUT("PUT", "更新"),

    /**
     * 删除请求。
     */
    DELETE("DELETE", "删除"),

    /**
     * 局部更新请求。
     */
    PATCH("PATCH", "局部更新");

    /**
     * 方法编码。
     */
    private final String code;

    /**
     * 方法描述。
     */
    private final String description;
}
