package com.trace.system.dto.rag;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * 向量索引统计。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class RagStatsResp {

    /**
     * 分块总数。
     */
    private Long total;

    /**
     * 各项目分块数。
     */
    private List<ProjectStat> projects;

    /**
     * 服务端是否已配置默认向量模型。
     */
    private Boolean embeddingConfigured;

    /**
     * 默认向量模型名称（未配置时为空）。
     */
    private String model;

    /**
     * 向量维度。
     */
    private Integer dimensions;

    /**
     * 单项目分块统计。
     */
    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ProjectStat {

        /**
         * 项目编码。
         */
        private String projectCode;

        /**
         * 分块数。
         */
        private Long chunks;

        /**
         * 最近同步时间。
         */
        private String updatedAt;
    }
}
