package com.trace.system.config;

import com.baomidou.mybatisplus.core.handlers.MetaObjectHandler;
import org.apache.ibatis.reflection.MetaObject;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.time.LocalDateTime;

/**
 * 审计字段自动填充处理器。
 * <p>
 * 在插入时自动填充创建时间、更新时间、创建人、更新人、逻辑删除标记与乐观锁版本号，
 * 在更新时自动刷新更新时间与更新人。当前操作人优先从请求头X-User获取，缺省为system。
 * </p>
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Component
public class MetaObjectHandlerConfig implements MetaObjectHandler {

    /**
     * 插入操作时填充审计字段。
     *
     * @param metaObject 元数据对象
     */
    @Override
    public void insertFill(MetaObject metaObject) {
        LocalDateTime now = LocalDateTime.now();
        String currentUser = getCurrentUser();
        this.strictInsertFill(metaObject, "createTime", LocalDateTime.class, now);
        this.strictInsertFill(metaObject, "updateTime", LocalDateTime.class, now);
        this.strictInsertFill(metaObject, "createBy", String.class, currentUser);
        this.strictInsertFill(metaObject, "updateBy", String.class, currentUser);
        this.strictInsertFill(metaObject, "deleted", Integer.class, 0);
        this.strictInsertFill(metaObject, "version", Integer.class, 0);
    }

    /**
     * 更新操作时填充审计字段。
     *
     * @param metaObject 元数据对象
     */
    @Override
    public void updateFill(MetaObject metaObject) {
        this.strictUpdateFill(metaObject, "updateTime", LocalDateTime.class, LocalDateTime.now());
        this.strictUpdateFill(metaObject, "updateBy", String.class, getCurrentUser());
    }

    /**
     * 获取当前操作人标识。
     * <p>
     * 优先读取请求头X-User，非Web上下文或请求头为空时返回系统默认操作人。
     * </p>
     *
     * @return 当前操作人标识
     */
    private String getCurrentUser() {
        ServletRequestAttributes attributes =
                (ServletRequestAttributes) RequestContextHolder.getRequestAttributes();
        if (attributes != null) {
            String user = attributes.getRequest().getHeader("X-User");
            if (StringUtils.hasText(user)) {
                return user;
            }
        }
        return "system";
    }
}
