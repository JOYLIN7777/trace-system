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

    /** 分支来源会话主键（普通会话为空） */
    private Long parentSessionId;

    /** 分叉点消息主键（整会话复制为空） */
    private Long forkFromMessageId;
}
