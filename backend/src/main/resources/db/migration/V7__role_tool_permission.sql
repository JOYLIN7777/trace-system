-- 第二十二轮：统一工具权限（角色 × 工具权限矩阵，数据库驱动，管理员在「系统维护 → 权限管理」页签统一维护）

CREATE TABLE IF NOT EXISTS role_tool_permission (
    id BIGSERIAL PRIMARY KEY,
    role VARCHAR(32) NOT NULL,
    tool_name VARCHAR(64) NOT NULL,
    allowed BOOLEAN NOT NULL DEFAULT FALSE,
    update_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_role_tool_permission UNIQUE (role, tool_name)
);

COMMENT ON TABLE role_tool_permission IS '智能体工具权限矩阵：角色 × 工具是否允许调用（前端按此过滤工具定义，后端代理转发前再兜底过滤）';
COMMENT ON COLUMN role_tool_permission.role IS '角色：user 普通用户 / admin 管理员';
COMMENT ON COLUMN role_tool_permission.tool_name IS '工具名（与后端 ToolPermissionRegistry 工具目录一致，未知工具默认拒绝）';
COMMENT ON COLUMN role_tool_permission.allowed IS '该角色是否允许使用该工具';
COMMENT ON COLUMN role_tool_permission.update_time IS '最近修改时间';

-- 默认权限：管理员全部工具可用；普通用户除写入类工具（save_project_analysis）外全部可用
INSERT INTO role_tool_permission (role, tool_name, allowed)
VALUES
    ('user', 'list_projects', TRUE),
    ('user', 'open_page', TRUE),
    ('user', 'search_knowledge', TRUE),
    ('user', 'search_code', TRUE),
    ('user', 'list_interfaces', TRUE),
    ('user', 'get_interface_detail', TRUE),
    ('user', 'get_change_detail', TRUE),
    ('user', 'get_runbook', TRUE),
    ('user', 'get_project_overview', TRUE),
    ('user', 'trace_question', TRUE),
    ('user', 'inspect_archive', TRUE),
    ('user', 'save_project_analysis', FALSE),
    ('user', 'compare_changes', TRUE),
    ('user', 'timeline', TRUE),
    ('user', 'find_usage', TRUE),
    ('user', 'explain_error', TRUE),
    ('admin', 'list_projects', TRUE),
    ('admin', 'open_page', TRUE),
    ('admin', 'search_knowledge', TRUE),
    ('admin', 'search_code', TRUE),
    ('admin', 'list_interfaces', TRUE),
    ('admin', 'get_interface_detail', TRUE),
    ('admin', 'get_change_detail', TRUE),
    ('admin', 'get_runbook', TRUE),
    ('admin', 'get_project_overview', TRUE),
    ('admin', 'trace_question', TRUE),
    ('admin', 'inspect_archive', TRUE),
    ('admin', 'save_project_analysis', TRUE),
    ('admin', 'compare_changes', TRUE),
    ('admin', 'timeline', TRUE),
    ('admin', 'find_usage', TRUE),
    ('admin', 'explain_error', TRUE)
ON CONFLICT (role, tool_name) DO NOTHING;
