package com.trace.system.dto.resp;

import com.fasterxml.jackson.annotation.JsonFormat;
import lombok.Data;

import java.io.Serializable;
import java.time.LocalDateTime;

/**
 * 运维手册响应对象。
 * <p>
 * 在业务字段基础上携带主键与审计信息，供详情与分页列表接口返回。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class OpsRunbookResp implements Serializable {

    private static final long serialVersionUID = 1L;

    /**
     * 主键标识。
     */
    private Long id;

    /**
     * 手册标题。
     */
    private String title;

    /**
     * 手册分类。
     */
    private String category;

    /**
     * 手册详细内容。
     */
    private String content;

    /**
     * 严重程度。
     */
    private String severity;

    /**
     * 手册负责人。
     */
    private String owner;

    /**
     * 乐观锁版本号。
     */
    private Integer version;

    /**
     * 创建时间。
     */
    @JsonFormat(pattern = "yyyy-MM-dd HH:mm:ss", timezone = "GMT+8")
    private LocalDateTime createTime;

    /**
     * 更新时间。
     */
    @JsonFormat(pattern = "yyyy-MM-dd HH:mm:ss", timezone = "GMT+8")
    private LocalDateTime updateTime;

    /**
     * 创建人。
     */
    private String createBy;

    /**
     * 更新人。
     */
    private String updateBy;
}
