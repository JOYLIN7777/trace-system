-- GitHub 增量同步：每个项目一条配置（仓库、分支、Token 密文、轮询开关与同步状态）
CREATE TABLE IF NOT EXISTS github_sync_config (
    id                BIGSERIAL PRIMARY KEY,
    project_code      VARCHAR(64)  NOT NULL,
    repo              VARCHAR(160) NOT NULL,
    branch            VARCHAR(160) NOT NULL DEFAULT 'main',
    token_enc         TEXT,
    enabled           BOOLEAN      NOT NULL DEFAULT TRUE,
    last_commit_sha   VARCHAR(64),
    last_sync_at      BIGINT,
    last_sync_status  VARCHAR(16),
    last_sync_message TEXT,
    update_time       BIGINT       NOT NULL DEFAULT 0,
    CONSTRAINT uk_github_sync_config UNIQUE (project_code)
);

COMMENT ON TABLE github_sync_config IS 'GitHub 仓库增量同步配置（手动重新同步 + 后端定时轮询共用）';
COMMENT ON COLUMN github_sync_config.repo IS '仓库标识 owner/repo';
COMMENT ON COLUMN github_sync_config.token_enc IS 'GitHub Token 密文（AES-256-GCM，前缀 enc:v1:），不对外下发明文';
COMMENT ON COLUMN github_sync_config.last_sync_at IS '最近一次成功同步的毫秒时间戳，同时作为下一轮增量拉取起点';

-- 同步日志：保留最近记录，供界面展示「最近同步结果」
CREATE TABLE IF NOT EXISTS github_sync_log (
    id           BIGSERIAL PRIMARY KEY,
    project_code VARCHAR(64)  NOT NULL,
    status       VARCHAR(16)  NOT NULL,
    new_commits  INTEGER      NOT NULL DEFAULT 0,
    message      TEXT,
    trigger_type VARCHAR(16)  NOT NULL DEFAULT 'MANUAL',
    create_time  BIGINT       NOT NULL DEFAULT 0
);

COMMENT ON TABLE github_sync_log IS 'GitHub 同步历史（手动/定时）';
CREATE INDEX IF NOT EXISTS idx_github_sync_log_project ON github_sync_log (project_code, create_time DESC);
