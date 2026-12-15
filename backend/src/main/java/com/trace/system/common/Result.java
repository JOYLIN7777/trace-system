package com.trace.system.common;

import com.trace.system.exception.BusinessException;
import lombok.Data;

import java.io.Serializable;
import java.util.UUID;

/**
 * 全局统一响应结果封装类。
 * <p>
 * 所有接口均返回该结构，包含业务状态码code、提示信息message、业务数据data与链路追踪标识traceId。
 * traceId在每次响应生成时自动填充，便于跨系统问题定位与全链路排查。
 * </p>
 *
 * @param <T> 业务数据类型
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class Result<T> implements Serializable {

    private static final long serialVersionUID = 1L;

    /**
     * 业务状态码，200表示成功，其他值表示失败。
     */
    private Integer code;

    /**
     * 响应提示信息。
     */
    private String message;

    /**
     * 响应业务数据。
     */
    private T data;

    /**
     * 链路追踪标识，用于全链路问题定位。
     */
    private String traceId;

    /**
     * 构造成功响应，不带业务数据。
     *
     * @param <T> 业务数据类型
     * @return 成功响应结果
     */
    public static <T> Result<T> success() {
        return success(null);
    }

    /**
     * 构造成功响应，携带业务数据。
     *
     * @param data 业务数据
     * @param <T>  业务数据类型
     * @return 成功响应结果
     */
    public static <T> Result<T> success(T data) {
        return build(ResultCode.SUCCESS.getCode(), ResultCode.SUCCESS.getMessage(), data);
    }

    /**
     * 构造成功响应，自定义提示信息并携带业务数据。
     *
     * @param message 自定义提示信息
     * @param data    业务数据
     * @param <T>     业务数据类型
     * @return 成功响应结果
     */
    public static <T> Result<T> success(String message, T data) {
        return build(ResultCode.SUCCESS.getCode(), message, data);
    }

    /**
     * 构造失败响应，使用错误码枚举。
     *
     * @param resultCode 错误码枚举
     * @param <T>        业务数据类型
     * @return 失败响应结果
     */
    public static <T> Result<T> fail(ResultCode resultCode) {
        return build(resultCode.getCode(), resultCode.getMessage(), null);
    }

    /**
     * 构造失败响应，使用业务异常。
     *
     * @param exception 业务异常
     * @param <T>       业务数据类型
     * @return 失败响应结果
     */
    public static <T> Result<T> fail(BusinessException exception) {
        return build(exception.getCode(), exception.getMessage(), null);
    }

    /**
     * 构造失败响应，自定义状态码与提示信息。
     *
     * @param code    状态码
     * @param message 提示信息
     * @param <T>     业务数据类型
     * @return 失败响应结果
     */
    public static <T> Result<T> fail(Integer code, String message) {
        return build(code, message, null);
    }

    /**
     * 统一构建响应结果并填充链路追踪标识。
     *
     * @param code    状态码
     * @param message 提示信息
     * @param data    业务数据
     * @param <T>     业务数据类型
     * @return 响应结果
     */
    private static <T> Result<T> build(Integer code, String message, T data) {
        Result<T> result = new Result<>();
        result.setCode(code);
        result.setMessage(message);
        result.setData(data);
        result.setTraceId(UUID.randomUUID().toString().replace("-", ""));
        return result;
    }
}
