package com.trace.system.common;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableLogic;
import com.baomidou.mybatisplus.annotation.Version;
import lombok.Data;

import java.io.Serializable;
import java.time.LocalDateTime;

/**
 * 实体审计字段抽象基类。
 * <p>
 * 统一封装主键、逻辑删除标记、乐观锁版本号与四类审计字段。
 * 逻辑删除、乐观锁与审计字段均由MetaObjectHandler自动填充，子类仅需关注业务字段。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public abstract class BaseEntity implements Serializable {

    private static final long serialVersionUID = 1L;

    /**
     * 主键标识，采用雪花算法自动生成。
     */
    @TableId(type = IdType.ASSIGN_ID)
    private Long id;

    /**
     * 逻辑删除标记，0表示未删除，1表示已删除。
     */
    @TableLogic
    @TableField(fill = FieldFill.INSERT)
    private Integer deleted;

    /**
     * 乐观锁版本号，每次更新自动递增。
     */
    @Version
    @TableField(fill = FieldFill.INSERT)
    private Integer version;

    /**
     * 创建时间，插入时自动填充。
     */
    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createTime;

    /**
     * 更新时间，插入与更新时自动填充。
     */
    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updateTime;

    /**
     * 创建人，插入时自动填充。
     */
    @TableField(fill = FieldFill.INSERT)
    private String createBy;

    /**
     * 更新人，插入与更新时自动填充。
     */
    @TableField(fill = FieldFill.INSERT_UPDATE)
    private String updateBy;
}
