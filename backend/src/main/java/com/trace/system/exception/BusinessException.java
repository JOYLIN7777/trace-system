package com.trace.system.exception;

import com.trace.system.common.ResultCode;
import lombok.Getter;

/**
 * 自定义业务异常。
 * <p>
 * 用于中断业务流程并携带明确的业务状态码与提示信息，
 * 由全局异常处理器统一捕获并转换为标准响应结果。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Getter
public class BusinessException extends RuntimeException {

    private static final long serialVersionUID = 1L;

    /**
     * 业务状态码。
     */
    private final Integer code;

    /**
     * 基于错误码枚举构造业务异常。
     *
     * @param resultCode 错误码枚举
     */
    public BusinessException(ResultCode resultCode) {
        super(resultCode.getMessage());
        this.code = resultCode.getCode();
    }

    /**
     * 基于自定义状态码与提示信息构造业务异常。
     *
     * @param code    业务状态码
     * @param message 提示信息
     */
    public BusinessException(Integer code, String message) {
        super(message);
        this.code = code;
    }

    /**
     * 基于提示信息构造业务异常，状态码默认为通用业务错误。
     *
     * @param message 提示信息
     */
    public BusinessException(String message) {
        super(message);
        this.code = ResultCode.BUSINESS_ERROR.getCode();
    }
}
