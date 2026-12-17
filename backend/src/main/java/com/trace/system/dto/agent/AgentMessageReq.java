package com.trace.system.dto.agent;

import lombok.Data;

import java.util.List;
import java.util.Map;

/**
 * 消息保存请求。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class AgentMessageReq {

    /** 角色（user / assistant） */
    private String role;

    /** 正文 */
    private String content;

    /** 工具调用步骤 */
    private List<Map<String, Object>> steps;

    /** 落地页链接 */
    private List<Map<String, Object>> links;

    /** 引用出处 */
    private List<Map<String, Object>> citations;

    /** 推荐追问 */
    private List<String> suggestions;

    /** 本轮用量 */
    private Map<String, Object> usage;

    /** 错误信息 */
    private String error;
}
