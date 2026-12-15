package com.trace.system.common;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 全局业务状态码枚举。
 * <p>
 * 统一定义系统对外返回的状态码与提示信息，便于前端与调用方进行标准化处理。
 * 2xx表示成功，4xx表示客户端请求错误，5xx表示服务端错误，1xxx为系统自定义业务码。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Getter
@AllArgsConstructor
public enum ResultCode {

    /**
     * 操作成功。
     */
    SUCCESS(200, "操作成功"),

    /**
     * 请求参数校验失败。
     */
    PARAM_VALIDATE_FAILED(1001, "请求参数校验失败"),

    /**
     * 通用业务处理失败。
     */
    BUSINESS_ERROR(1002, "业务处理失败"),

    /**
     * 请求的数据不存在。
     */
    DATA_NOT_FOUND(1003, "数据不存在"),

    /**
     * 业务编码重复冲突。
     */
    DUPLICATE_CODE(1004, "编码已存在"),

    /**
     * 请求方法不支持。
     */
    METHOD_NOT_ALLOWED(1005, "请求方法不支持"),

    /**
     * 未配置向量模型（Embedding）。
     */
    RAG_NOT_CONFIGURED(1006, "未配置向量模型（Embedding）"),

    /**
     * 向量模型调用失败。
     */
    RAG_CALL_FAILED(1007, "向量模型调用失败"),

    /**
     * 登录认证失败（用户名或密码错误、账号停用等）。
     */
    AUTH_FAILED(1008, "登录认证失败"),

    /**
     * 未授权访问。
     */
    UNAUTHORIZED(401, "未授权访问"),

    /**
     * 禁止访问。
     */
    FORBIDDEN(403, "禁止访问"),

    /**
     * 资源不存在。
     */
    NOT_FOUND(404, "资源不存在"),

    /**
     * 系统内部异常。
     */
    INTERNAL_SERVER_ERROR(500, "系统内部异常");

    /**
     * 状态码。
     */
    private final Integer code;

    /**
     * 提示信息。
     */
    private final String message;
}
