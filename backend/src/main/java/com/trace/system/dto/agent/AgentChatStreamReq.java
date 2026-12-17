package com.trace.system.dto.agent;

import lombok.Data;

import java.util.List;
import java.util.Map;

/**
 * 智能体对话流式请求（后端代理转发到上游模型服务商）。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class AgentChatStreamReq {

    /** 模型配置主键（不传则用默认模型） */
    private Long modelId;

    /** 当前所在项目编码（用于按项目统计 token 用量，项目列表页为空） */
    private String projectCode;

    /** OpenAI 格式消息列表 */
    private List<Map<String, Object>> messages;

    /** 工具定义（OpenAI tools 格式） */
    private List<Map<String, Object>> tools;

    /** 工具选择策略 */
    private String toolChoice;

    /** 采样温度 */
    private Double temperature;
}
