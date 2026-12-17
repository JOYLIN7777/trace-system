-- 智能体会话与消息（服务端持久化，按用户 + 项目隔离）
CREATE TABLE IF NOT EXISTS agent_chat_session (
    id           BIGSERIAL PRIMARY KEY,
    user_id      BIGINT       NOT NULL,
    project_code VARCHAR(64)  NOT NULL DEFAULT '',
    title        VARCHAR(200) NOT NULL DEFAULT '新对话',
    create_time  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_agent_chat_session_user_project ON agent_chat_session (user_id, project_code);

COMMENT ON TABLE agent_chat_session IS '智能体对话会话表（按登录用户 + 项目编码隔离，服务端唯一数据源）';
COMMENT ON COLUMN agent_chat_session.id IS '主键';
COMMENT ON COLUMN agent_chat_session.user_id IS '所属登录用户主键';
COMMENT ON COLUMN agent_chat_session.project_code IS '所属项目编码（项目列表页为空字符串）';
COMMENT ON COLUMN agent_chat_session.title IS '会话标题（取首问前 18 字）';
COMMENT ON COLUMN agent_chat_session.create_time IS '创建时间';
COMMENT ON COLUMN agent_chat_session.update_time IS '最后更新时间（有新消息时刷新）';

CREATE TABLE IF NOT EXISTS agent_chat_message (
    id          BIGSERIAL PRIMARY KEY,
    session_id  BIGINT      NOT NULL,
    user_id     BIGINT      NOT NULL,
    role        VARCHAR(16) NOT NULL,
    content     TEXT        NOT NULL DEFAULT '',
    steps       JSONB,
    links       JSONB,
    citations   JSONB,
    suggestions JSONB,
    usage       JSONB,
    error       TEXT,
    create_time TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_agent_chat_message_session ON agent_chat_message (session_id);

COMMENT ON TABLE agent_chat_message IS '智能体对话消息表（提问、回答、工具步骤、推荐追问、用量与错误）';
COMMENT ON COLUMN agent_chat_message.id IS '主键';
COMMENT ON COLUMN agent_chat_message.session_id IS '所属会话主键';
COMMENT ON COLUMN agent_chat_message.user_id IS '所属登录用户主键';
COMMENT ON COLUMN agent_chat_message.role IS '角色（user / assistant）';
COMMENT ON COLUMN agent_chat_message.content IS '消息正文（助手回答已剥离推荐追问标记块）';
COMMENT ON COLUMN agent_chat_message.steps IS '本轮工具调用步骤（JSON 数组）';
COMMENT ON COLUMN agent_chat_message.links IS '本轮落地页链接（JSON 数组）';
COMMENT ON COLUMN agent_chat_message.citations IS '本地检索模式引用出处（JSON 数组）';
COMMENT ON COLUMN agent_chat_message.suggestions IS '推荐追问（JSON 数组）';
COMMENT ON COLUMN agent_chat_message.usage IS '本轮模型用量（prompt/completion/total tokens、耗时）';
COMMENT ON COLUMN agent_chat_message.error IS '错误信息（正常回答为空）';
COMMENT ON COLUMN agent_chat_message.create_time IS '创建时间';

-- 智能体模型配置（管理员维护，API Key 加密存储，不下发前端）
CREATE TABLE IF NOT EXISTS agent_model_config (
    id          BIGSERIAL PRIMARY KEY,
    name        VARCHAR(100) NOT NULL,
    provider    VARCHAR(32)  NOT NULL,
    base_url    VARCHAR(500) NOT NULL,
    api_key     TEXT         NOT NULL DEFAULT '',
    model       VARCHAR(120) NOT NULL,
    enabled     BOOLEAN      NOT NULL DEFAULT TRUE,
    is_default  BOOLEAN      NOT NULL DEFAULT FALSE,
    create_time TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
);

COMMENT ON TABLE agent_model_config IS '智能体对话模型配置表（管理员维护，API Key 加密存储在后端，前端只拿掩码）';
COMMENT ON COLUMN agent_model_config.id IS '主键';
COMMENT ON COLUMN agent_model_config.name IS '配置名称（展示用，如「DeepSeek 生产」）';
COMMENT ON COLUMN agent_model_config.provider IS '服务商标识（deepseek / dashscope / hunyuan / openai / custom）';
COMMENT ON COLUMN agent_model_config.base_url IS 'OpenAI 兼容 Base URL（如 https://api.deepseek.com/v1）';
COMMENT ON COLUMN agent_model_config.api_key IS 'API Key（AES-GCM 加密存储，格式 enc:v1:<base64>）';
COMMENT ON COLUMN agent_model_config.model IS '模型名称（如 deepseek-chat）';
COMMENT ON COLUMN agent_model_config.enabled IS '是否启用';
COMMENT ON COLUMN agent_model_config.is_default IS '是否默认模型';
COMMENT ON COLUMN agent_model_config.create_time IS '创建时间';
COMMENT ON COLUMN agent_model_config.update_time IS '更新时间';

-- 智能体模型调用用量（排障与成本统计）
CREATE TABLE IF NOT EXISTS agent_usage_log (
    id                BIGSERIAL PRIMARY KEY,
    user_id           BIGINT,
    model_id          BIGINT,
    model             VARCHAR(120),
    provider          VARCHAR(32),
    prompt_tokens     INTEGER   NOT NULL DEFAULT 0,
    completion_tokens INTEGER   NOT NULL DEFAULT 0,
    total_tokens      INTEGER   NOT NULL DEFAULT 0,
    duration_ms       BIGINT    NOT NULL DEFAULT 0,
    success           BOOLEAN   NOT NULL DEFAULT TRUE,
    error_message     TEXT,
    create_time       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_agent_usage_log_time ON agent_usage_log (create_time);

COMMENT ON TABLE agent_usage_log IS '智能体模型调用用量日志（按请求记录 token 用量、耗时与失败原因）';
COMMENT ON COLUMN agent_usage_log.id IS '主键';
COMMENT ON COLUMN agent_usage_log.user_id IS '发起请求的用户主键';
COMMENT ON COLUMN agent_usage_log.model_id IS '使用的模型配置主键';
COMMENT ON COLUMN agent_usage_log.model IS '实际调用的模型名称';
COMMENT ON COLUMN agent_usage_log.provider IS '服务商标识';
COMMENT ON COLUMN agent_usage_log.prompt_tokens IS '输入 token 数';
COMMENT ON COLUMN agent_usage_log.completion_tokens IS '输出 token 数';
COMMENT ON COLUMN agent_usage_log.total_tokens IS '总 token 数';
COMMENT ON COLUMN agent_usage_log.duration_ms IS '请求耗时（毫秒）';
COMMENT ON COLUMN agent_usage_log.success IS '是否成功';
COMMENT ON COLUMN agent_usage_log.error_message IS '失败原因';
COMMENT ON COLUMN agent_usage_log.create_time IS '记录时间';
