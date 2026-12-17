/**
 * 智能体提示词配置加载与渲染：
 * 提示词正文全部放在 src/config/agent-prompt.json（可按需修改，无需改代码），
 * 这里只负责读取配置、替换运行时占位符（当前路径 / 当前项目 / 项目规模 / 角色说明）并拼装成 system 消息。
 */
import rawConfig from '@/config/agent-prompt.json';

export interface AgentPromptRule {
  id: string;
  text: string;
}

export interface AgentPromptConfig {
  version: number;
  description?: string;
  intro: string;
  toolsLine: string;
  roleLines: { admin: string; user: string };
  methodTitle: string;
  rules: AgentPromptRule[];
  followUp: { title: string; example: string[]; note: string };
  extraRules?: AgentPromptRule[];
}

export interface SystemPromptVars {
  currentPath: string;
  projectLine: string;
  projectDetail: string;
  roleLine: string;
}

/** 读取提示词配置（唯一来源：src/config/agent-prompt.json） */
export function getAgentPromptConfig(): AgentPromptConfig {
  return rawConfig as AgentPromptConfig;
}

/** 替换 {{key}} 占位符 */
export function fillPromptPlaceholders(template: string, vars: Record<string, string>): string {
  return String(template ?? '').replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key: string) => (
    key in vars ? vars[key] : ''
  ));
}

/** 按配置与运行时变量渲染完整 system 提示词 */
export function renderSystemPrompt(vars: SystemPromptVars): string {
  const cfg = getAgentPromptConfig();
  const map: Record<string, string> = {
    currentPath: vars.currentPath,
    projectLine: vars.projectLine,
    projectDetail: vars.projectDetail,
    roleLine: vars.roleLine,
  };
  const lines: string[] = [
    fillPromptPlaceholders(cfg.intro, map),
    '',
    fillPromptPlaceholders(cfg.toolsLine, map),
    fillPromptPlaceholders(vars.roleLine, map),
    '',
    cfg.methodTitle,
  ];
  for (const rule of cfg.rules) {
    lines.push(fillPromptPlaceholders(rule.text, map));
  }
  lines.push(fillPromptPlaceholders(cfg.followUp.title, map));
  lines.push(...cfg.followUp.example);
  lines.push(fillPromptPlaceholders(cfg.followUp.note, map));
  for (const rule of cfg.extraRules ?? []) {
    lines.push(fillPromptPlaceholders(rule.text, map));
  }
  return lines.join('\n');
}
