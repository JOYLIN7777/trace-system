package com.trace.system.dto.agent;

import lombok.Data;

/**
 * 会话分支请求：从原会话（全部消息或某条消息之前）复制出一个新会话。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class AgentForkReq {

    /** 新会话标题（不传则用「原标题（分支）」） */
    private String title;

    /** 分叉点消息主键（只复制 id <= 该值的消息；不传表示复制全部消息） */
    private Long upToMessageId;
}
