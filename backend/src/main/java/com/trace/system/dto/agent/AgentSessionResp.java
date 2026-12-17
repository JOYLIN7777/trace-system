package com.trace.system.dto.agent;

import lombok.Data;

/**
 * 会话列表项响应。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class AgentSessionResp {

    /** 主键 */
    private Long id;

    /** 所属项目编码 */
    private String projectCode;

    /** 会话标题 */
    private String title;

    /** 创建时间 */
    private String createTime;

    /** 最后更新时间 */
    private String updateTime;
}
