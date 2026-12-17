package com.trace.system.service;

import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 模型调用极简熔断器：按模型配置维度统计连续失败，达到阈值后打开熔断 60 秒。
 * <p>
 * 熔断打开期间该模型不再被选中，请求自动回退到其他健康模型；
 * 熔断到期后第一次请求作为半开试探，成功关闭熔断、失败立即重新打开。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Component
public class AgentCircuitBreaker {

    /** 连续失败阈值 */
    private static final int FAILURE_THRESHOLD = 3;

    /** 熔断打开时长（毫秒） */
    private static final long OPEN_MILLIS = 60_000L;

    private final Map<Long, State> states = new ConcurrentHashMap<>();

    /**
     * 当前是否允许调用该模型。
     *
     * @param modelId 模型配置主键
     * @return true 表示允许
     */
    public boolean allow(Long modelId) {
        if (modelId == null) {
            return true;
        }
        State s = states.get(modelId);
        if (s == null) {
            return true;
        }
        synchronized (s) {
            if (s.openUntil > 0 && System.currentTimeMillis() < s.openUntil) {
                return false;
            }
            if (s.openUntil > 0) {
                // 熔断到期：进入半开试探
                s.halfOpen = true;
                s.openUntil = 0;
            }
            return true;
        }
    }

    /**
     * 是否处于熔断打开期。
     *
     * @param modelId 模型配置主键
     * @return true 表示熔断中
     */
    public boolean isOpen(Long modelId) {
        if (modelId == null) {
            return false;
        }
        State s = states.get(modelId);
        if (s == null) {
            return false;
        }
        synchronized (s) {
            return s.openUntil > 0 && System.currentTimeMillis() < s.openUntil;
        }
    }

    /**
     * 调用成功：清零失败计数并关闭熔断。
     *
     * @param modelId 模型配置主键
     */
    public void success(Long modelId) {
        if (modelId == null) {
            return;
        }
        State s = states.get(modelId);
        if (s == null) {
            return;
        }
        synchronized (s) {
            s.failures = 0;
            s.openUntil = 0;
            s.halfOpen = false;
        }
    }

    /**
     * 调用失败：累计失败次数，达到阈值或半开试探失败时打开熔断。
     *
     * @param modelId 模型配置主键
     */
    public void failure(Long modelId) {
        if (modelId == null) {
            return;
        }
        State s = states.computeIfAbsent(modelId, k -> new State());
        synchronized (s) {
            if (s.halfOpen) {
                s.halfOpen = false;
                s.failures = 0;
                s.openUntil = System.currentTimeMillis() + OPEN_MILLIS;
                return;
            }
            s.failures++;
            if (s.failures >= FAILURE_THRESHOLD) {
                s.failures = 0;
                s.openUntil = System.currentTimeMillis() + OPEN_MILLIS;
            }
        }
    }

    /**
     * 熔断状态。
     */
    private static class State {
        int failures;
        long openUntil;
        boolean halfOpen;
    }
}
