-- 第二十轮：会话分支、引用归因、图片提问、按项目的用量统计

-- 1) 会话分支：记录分支来源会话与分叉点消息
ALTER TABLE agent_chat_session ADD COLUMN IF NOT EXISTS parent_session_id BIGINT;
ALTER TABLE agent_chat_session ADD COLUMN IF NOT EXISTS fork_from_message_id BIGINT;

COMMENT ON COLUMN agent_chat_session.parent_session_id IS '分支来源会话主键（普通会话为空；fork 出来的会话指向原会话）';
COMMENT ON COLUMN agent_chat_session.fork_from_message_id IS '分叉点消息主键（从该消息处复制出分支；为空表示整会话复制）';

-- 2) 消息：源码引用归因与图片附件
ALTER TABLE agent_chat_message ADD COLUMN IF NOT EXISTS source_refs JSONB;
ALTER TABLE agent_chat_message ADD COLUMN IF NOT EXISTS attachments JSONB;

COMMENT ON COLUMN agent_chat_message.source_refs IS '回答引用的源码出处（JSON 数组：file/line/snippet/term/route/label）';
COMMENT ON COLUMN agent_chat_message.attachments IS '用户提问附带的图片附件（JSON 数组：url 为压缩后的 data URL）';

-- 3) 用量日志：按项目维度统计
ALTER TABLE agent_usage_log ADD COLUMN IF NOT EXISTS project_code VARCHAR(64) NOT NULL DEFAULT '';

COMMENT ON COLUMN agent_usage_log.project_code IS '发起请求时所在项目编码（项目列表页为空字符串，旧记录为空字符串）';

CREATE INDEX IF NOT EXISTS idx_agent_usage_log_project ON agent_usage_log (project_code);
CREATE INDEX IF NOT EXISTS idx_agent_usage_log_model ON agent_usage_log (model_id);
