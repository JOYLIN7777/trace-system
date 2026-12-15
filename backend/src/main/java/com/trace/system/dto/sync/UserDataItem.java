package com.trace.system.dto.sync;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * 前端本地数据同步项（键值对 + 更新时间）。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class UserDataItem {

    /**
     * 存储键（与前端 localStorage key 对应）。
     */
    private String key;

    /**
     * JSON 字符串内容。
     */
    private String payload;

    /**
     * 最后更新时间（毫秒时间戳）。
     */
    private Long updatedAt;
}
