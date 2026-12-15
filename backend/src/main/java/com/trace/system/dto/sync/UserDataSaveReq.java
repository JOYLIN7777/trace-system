package com.trace.system.dto.sync;

import lombok.Data;

/**
 * 保存单个前端数据项的请求。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class UserDataSaveReq {

    /**
     * JSON 字符串内容（与 localStorage 中保存的值一致）。
     */
    private String payload;

    /**
     * 客户端更新时间（毫秒时间戳，不传则由服务端取当前时间）。
     */
    private Long updatedAt;
}
