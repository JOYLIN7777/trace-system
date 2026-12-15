package com.trace.system.dto.req;

import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 变更记录分页查询请求对象。
 * <p>
 * 在通用分页参数基础上提供变更编号、变更类型、状态与破坏性标记的筛选条件。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class ChangeRecordQueryReq extends PageQuery {

    private static final long serialVersionUID = 1L;

    /**
     * 变更编号关键字，模糊匹配。
     */
    private String changeNo;

    /**
     * 变更类型，精确匹配。
     */
    private String changeType;

    /**
     * 变更状态，精确匹配。
     */
    private String status;

    /**
     * 是否破坏性变更，精确匹配。
     */
    private Boolean breaking;
}
