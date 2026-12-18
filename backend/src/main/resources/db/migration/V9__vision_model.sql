-- 图片提问需要视觉模型：qwen-plus 等纯文本模型会忽略 image_url，回「请提供图片」
-- 若已有 DashScope 默认模型，复制其 Base URL 与加密 Key，自动补一个 qwen3-vl-plus（非默认）。
-- 幂等：已存在 qwen3-vl-plus 配置时不做任何事；管理员可在「智能体设置」里改 Key/名称/启停。
INSERT INTO agent_model_config (name, provider, base_url, api_key, model, enabled, is_default, create_time, update_time)
SELECT '通义千问视觉 / qwen3-vl-plus', 'dashscope', d.base_url, d.api_key, 'qwen3-vl-plus', TRUE, FALSE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM agent_model_config d
WHERE d.is_default = TRUE
  AND d.provider = 'dashscope'
  AND d.api_key LIKE 'enc:v1:%'
  AND NOT EXISTS (
      SELECT 1 FROM agent_model_config v WHERE v.model = 'qwen3-vl-plus'
  );
