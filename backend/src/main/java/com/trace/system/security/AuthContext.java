package com.trace.system.security;

/**
 * 已登录用户上下文（由鉴权拦截器解析令牌后写入，请求结束时清理）。
 *
 * @author 追溯系统研发组
 * @since 1.0.0
 */
public final class AuthContext {

    /**
     * 当前请求的登录用户。
     */
    private static final ThreadLocal<AuthUser> HOLDER = new ThreadLocal<>();

    private AuthContext() {
    }

    /**
     * 写入当前登录用户。
     *
     * @param user 登录用户
     */
    public static void set(AuthUser user) {
        HOLDER.set(user);
    }

    /**
     * 读取当前登录用户。
     *
     * @return 登录用户，未登录时为 null
     */
    public static AuthUser get() {
        return HOLDER.get();
    }

    /**
     * 清理上下文，避免线程复用导致串号。
     */
    public static void clear() {
        HOLDER.remove();
    }

    /**
     * 登录用户最小信息。
     *
     * @param id       用户主键
     * @param username 登录用户名
     * @param role     角色（admin / user）
     * @param exp      令牌过期时间（毫秒时间戳）
     */
    public record AuthUser(Long id, String username, String role, long exp) {

        /**
         * 是否为管理员。
         *
         * @return true 表示管理员
         */
        public boolean isAdmin() {
            return "admin".equalsIgnoreCase(role);
        }
    }
}
