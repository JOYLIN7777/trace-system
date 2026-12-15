package com.trace.system.dto.auth;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * 登录响应。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class LoginResp {

    /**
     * 访问令牌（放在请求头 Authorization: Bearer <token>）。
     */
    private String token;

    /**
     * 过期时间（毫秒时间戳）。
     */
    private Long expiresAt;

    /**
     * 当前登录用户信息。
     */
    private UserInfo user;
}
