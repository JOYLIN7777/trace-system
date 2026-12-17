package com.trace.system.dto.agent;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 智能体用量统计响应（管理员查看，按时间范围聚合）：总量、按模型、按项目、按天与最近调用记录。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class AgentUsageStatsResp {

    /** 统计时间范围（天；0 表示全部） */
    private int days;

    /** 总量汇总 */
    private Summary total = new Summary();

    /** 按模型聚合 */
    private List<ModelRow> byModel = new ArrayList<>();

    /** 按项目聚合 */
    private List<ProjectRow> byProject = new ArrayList<>();

    /** 按天聚合（升序） */
    private List<DailyRow> daily = new ArrayList<>();

    /** 最近调用记录（最多 20 条） */
    private List<RecentRow> recent = new ArrayList<>();

    /** 总量汇总 */
    @Data
    public static class Summary {
        private long requests;
        private long successCount;
        private long failedCount;
        private long promptTokens;
        private long completionTokens;
        private long totalTokens;
        private long avgDurationMs;
    }

    /** 按模型聚合行 */
    @Data
    public static class ModelRow {
        private Long modelId;
        private String model;
        private String provider;
        private long requests;
        private long failedCount;
        private long promptTokens;
        private long completionTokens;
        private long totalTokens;
        private long avgDurationMs;
    }

    /** 按项目聚合行 */
    @Data
    public static class ProjectRow {
        private String projectCode;
        private long requests;
        private long failedCount;
        private long promptTokens;
        private long completionTokens;
        private long totalTokens;
    }

    /** 按天聚合行 */
    @Data
    public static class DailyRow {
        private String day;
        private long requests;
        private long failedCount;
        private long totalTokens;
    }

    /** 最近调用记录行 */
    @Data
    public static class RecentRow {
        private Long id;
        private String createTime;
        private String userName;
        private String projectCode;
        private String model;
        private String provider;
        private long promptTokens;
        private long completionTokens;
        private long totalTokens;
        private long durationMs;
        private Boolean success;
        private String errorMessage;
    }
}
