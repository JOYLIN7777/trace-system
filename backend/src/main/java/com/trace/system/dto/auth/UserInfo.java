package com.trace.system.dto.auth;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * 用户信息（不含密码哈希）。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class UserInfo {

    /**
     * 用户主键。
     */
    private Long id;

    /**
     * 登录用户名。
     */
    private String username;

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
     * 创建时间。
     */
    private String createTime;

    /**
     * 最后更新时间。
     */
    private String updateTime;
}
