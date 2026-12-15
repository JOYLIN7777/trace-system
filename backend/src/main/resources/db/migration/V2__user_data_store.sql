-- 前端本地数据（项目 / 档案 / 模型配置 / 助手对话等）的服务端同步存储
-- 解决不同访问地址（localhost:5173 与 localhost:8088）localStorage 按 origin 隔离导致的数据不一致
CREATE TABLE IF NOT EXISTS user_data_store (
    store_key   VARCHAR(160) PRIMARY KEY,
    payload     TEXT         NOT NULL,
    update_time BIGINT       NOT NULL DEFAULT 0
);

COMMENT ON TABLE user_data_store IS '前端本地数据（项目/档案/模型配置/对话等）的服务端同步存储';
COMMENT ON COLUMN user_data_store.store_key IS '存储键，与前端 localStorage key 对应（如 trace-agent-config）';
COMMENT ON COLUMN user_data_store.payload IS 'JSON 字符串内容（与 localStorage 中保存的值一致）';
COMMENT ON COLUMN user_data_store.update_time IS '最后更新时间（客户端毫秒时间戳，用于多端比较新旧）';
