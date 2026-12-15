package com.trace.system.dto.sync;

import lombok.Data;

import java.util.List;

/**
 * 批量保存前端数据项的请求。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class UserDataBatchReq {

    /**
     * 待保存的数据项列表。
     */
    private List<UserDataItem> items;
}
