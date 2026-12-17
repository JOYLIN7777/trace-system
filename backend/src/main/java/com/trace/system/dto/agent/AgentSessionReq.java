package com.trace.system.dto.agent;

import lombok.Data;

/**
 * 会话创建/重命名请求。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class AgentSessionReq {

    /** 项目编码（项目列表页为空字符串） */
    private String projectCode;

    /** 会话标题 */
    private String title;
}
