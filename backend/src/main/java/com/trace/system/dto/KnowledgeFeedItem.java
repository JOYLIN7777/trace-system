package com.trace.system.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * 推送给通用Agent平台内置知识库的轻量知识条目（只传标题、正文与页面深链）。
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class KnowledgeFeedItem {

    private String title;
    private String content;
    private String url;
}
