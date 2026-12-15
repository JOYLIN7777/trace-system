package com.trace.system.dto.auth;

import lombok.Data;

/**
 * 修改密码请求。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
public class PasswordChangeReq {

    /**
     * 原密码。
     */
    private String oldPassword;

    /**
     * 新密码（至少 6 位）。
     */
    private String newPassword;
}
