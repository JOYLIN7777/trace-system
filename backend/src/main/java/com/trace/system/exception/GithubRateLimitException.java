package com.trace.system.exception;

import lombok.Getter;

/**
 * GitHub 接口限流异常：携带配额恢复时间，便于定时轮询在限流窗口内直接跳过、
 * 不再重复请求 GitHub，也便于界面展示「限流等待中」而不是「上次失败」。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Getter
public class GithubRateLimitException extends BusinessException {

    private static final long serialVersionUID = 1L;

    /** 配额恢复时间（epoch 毫秒） */
    private final long retryAt;

    public GithubRateLimitException(long retryAt, String message) {
        super(429, message);
        this.retryAt = retryAt;
    }
}
