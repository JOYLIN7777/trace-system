package com.trace.system.dto.auth;

import lombok.Data;

/**
 * 登录请求。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class LoginReq {

    /**
     * 用户名。
     */
    private String username;

    /**
     * 明文密码。
     */
    private String password;
}
