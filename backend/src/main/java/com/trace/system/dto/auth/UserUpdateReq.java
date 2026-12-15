package com.trace.system.dto.auth;

import lombok.Data;

/**
 * 管理员编辑用户请求（只更新传入的非空字段）。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class UserUpdateReq {

    /**
     * 显示名称。
     */
    private String displayName;

    /**
     * 角色：admin / user。
     */
    private String role;

    /**
     * 状态：启用 / 停用。
     */
    private String status;

    /**
     * 重置密码（可选，不修改密码时留空）。
     */
    private String password;
}
