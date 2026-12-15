package com.trace.system.exception;

import com.trace.system.common.Result;
import com.trace.system.common.ResultCode;
import jakarta.validation.ConstraintViolationException;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.validation.FieldError;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.util.stream.Collectors;

/**
 * 全局异常处理器。
 * <p>
 * 统一拦截Controller层抛出的各类异常，转换为标准Result响应，
 * 避免异常堆栈直接暴露给调用方，同时保留服务端日志记录以便排查。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Slf4j
@RestControllerAdvice
public class GlobalExceptionHandler {

    /**
     * 处理业务异常。
     *
     * @param exception 业务异常
     * @return 标准失败响应
     */
    @ExceptionHandler(BusinessException.class)
    public Result<Void> handleBusinessException(BusinessException exception) {
        log.warn("业务异常: code={}, message={}", exception.getCode(), exception.getMessage());
        return Result.fail(exception.getCode(), exception.getMessage());
    }

    /**
     * 处理请求体参数校验失败异常。
     *
     * @param exception 参数校验异常
     * @return 标准失败响应
     */
    @ExceptionHandler(MethodArgumentNotValidException.class)
    public Result<Void> handleMethodArgumentNotValidException(MethodArgumentNotValidException exception) {
        String message = exception.getBindingResult().getFieldErrors().stream()
                .map(FieldError::getDefaultMessage)
                .collect(Collectors.joining("；"));
        log.warn("请求参数校验失败: {}", message);
        return Result.fail(ResultCode.PARAM_VALIDATE_FAILED.getCode(), message);
    }

    /**
     * 处理方法参数约束校验失败异常。
     *
     * @param exception 约束校验异常
     * @return 标准失败响应
     */
    @ExceptionHandler(ConstraintViolationException.class)
    public Result<Void> handleConstraintViolationException(ConstraintViolationException exception) {
        String message = exception.getConstraintViolations().stream()
                .map(violation -> violation.getMessage())
                .collect(Collectors.joining("；"));
        log.warn("参数约束校验失败: {}", message);
        return Result.fail(ResultCode.PARAM_VALIDATE_FAILED.getCode(), message);
    }

    /**
     * 处理请求方法不支持异常。
     *
     * @param exception 请求方法异常
     * @return 标准失败响应
     */
    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    public Result<Void> handleMethodNotSupportedException(HttpRequestMethodNotSupportedException exception) {
        log.warn("请求方法不支持: {}", exception.getMessage());
        return Result.fail(ResultCode.METHOD_NOT_ALLOWED);
    }

    /**
     * 处理请求体格式错误异常。
     *
     * @param exception 请求体解析异常
     * @return 标准失败响应
     */
    @ExceptionHandler(HttpMessageNotReadableException.class)
    public Result<Void> handleHttpMessageNotReadableException(HttpMessageNotReadableException exception) {
        log.warn("请求体格式错误: {}", exception.getMessage());
        return Result.fail(ResultCode.PARAM_VALIDATE_FAILED.getCode(), "请求体格式错误");
    }

    /**
     * 处理所有未预期异常的兜底方法。
     *
     * @param exception 系统异常
     * @return 标准失败响应
     */
    @ExceptionHandler(Exception.class)
    public Result<Void> handleException(Exception exception) {
        log.error("系统内部异常", exception);
        return Result.fail(ResultCode.INTERNAL_SERVER_ERROR);
    }
}
