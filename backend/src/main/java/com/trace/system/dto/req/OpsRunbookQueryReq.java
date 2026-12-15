package com.trace.system.dto.req;

import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 运维手册分页查询请求对象。
 * <p>
 * 在通用分页参数基础上提供标题、分类与严重程度的筛选条件。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class OpsRunbookQueryReq extends PageQuery {

    private static final long serialVersionUID = 1L;

    /**
     * 手册标题关键字，模糊匹配。
     */
    private String title;

    /**
     * 手册分类，精确匹配。
     */
    private String category;

    /**
     * 严重程度，精确匹配。
     */
    private String severity;
}
