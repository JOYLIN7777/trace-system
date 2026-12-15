-- 系统用户表：登录鉴权与权限维护（管理员 / 普通用户）
CREATE TABLE IF NOT EXISTS sys_user (
    id            BIGSERIAL    PRIMARY KEY,
    username      VARCHAR(64)  NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    display_name  VARCHAR(100) NOT NULL DEFAULT '',
    role          VARCHAR(20)  NOT NULL DEFAULT 'user',
    status        VARCHAR(20)  NOT NULL DEFAULT '启用',
    create_time   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
);

COMMENT ON TABLE sys_user IS '系统用户表（登录账号、角色与状态）';
COMMENT ON COLUMN sys_user.id IS '主键，自增';
COMMENT ON COLUMN sys_user.username IS '登录用户名，唯一';
COMMENT ON COLUMN sys_user.password_hash IS '密码哈希（PBKDF2-HMAC-SHA256，格式 pbkdf2$迭代次数$盐$哈希）';
COMMENT ON COLUMN sys_user.display_name IS '显示名称';
COMMENT ON COLUMN sys_user.role IS '角色：admin 管理员（可维护用户与系统设置）/ user 普通用户';
COMMENT ON COLUMN sys_user.status IS '账号状态：启用 / 停用';
COMMENT ON COLUMN sys_user.create_time IS '创建时间';
COMMENT ON COLUMN sys_user.update_time IS '最后更新时间';
