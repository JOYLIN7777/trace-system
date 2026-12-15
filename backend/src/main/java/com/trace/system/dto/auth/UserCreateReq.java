package com.trace.system.dto.auth;

import lombok.Data;

/**
 * 管理员新增用户请求。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class UserCreateReq {

    /**
     * 登录用户名（字母/数字/下划线/短横线，2~32 位）。
     */
    private String username;

    /**
     * 初始密码（至少 6 位）。
     */
    private String password;

    /**
     * 显示名称。
     */
    private String displayName;

    /**
     * 角色：admin / user，默认 user。
     */
    private String role;

    /**
     * 状态：启用 / 停用，默认启用。
     */
    private String status;
}
