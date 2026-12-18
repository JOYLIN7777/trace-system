/**
 * 智能体辅助分析补全：把导入解析出的项目摘要交给已配置的大模型，
 * 让它补全项目描述、术语表、依赖、启动步骤、架构决策、业务链路与运维手册。
 * 输出严格 JSON；解析失败或字段类型不对时忽略对应字段，不覆盖已有解析结果（除非模型给出更完整内容）。
 */
import { completeChatOnce, isAgentConfigured, type AgentConfig } from '@/lib/agent';
import type { AdrItem, BusinessFlow, OpsRunbook } from '@/types';
import type { ImportPreview } from '@/lib/projectImport';

export interface EnrichPatch {
  description?: string;
  glossary?: Array<{ term: string; meaning: string }>;
  dependencies?: string[];
  setupSteps?: string[];
  accessEntry?: string;
  architecture?: string;
  adrs?: AdrItem[];
  flows?: BusinessFlow[];
  runbooks?: OpsRunbook[];
}

function buildProjectDigest(p: ImportPreview): string {
  const ifaceLines = p.interfaces.slice(0, 60).map((a) => `- ${a.interfaceId} ${a.method} ${a.path} | ${a.name} | ${a.module} | ${a.summary.slice(0, 80)}`);
  const pageLines = p.frontendPages.slice(0, 30).map(
    (pg) => `- ${pg.path}（${pg.name}，${pg.sourceFile}）→ ${pg.apis.slice(0, 6).map((a) => `${a.method} ${a.path}`).join('；') || '无调用'}`,
  );
  return [
    `项目名称：${p.projectName}`,
    `项目编码：${p.projectCode}`,
    `来源：${p.sourceType === 'github' ? 'GitHub ' + p.sourceUrl : p.sourceUrl}`,
    `描述（解析）：${p.description}`,
    `技术栈：${p.techStack.join(' / ')}`,
    `模块：${p.modules.map((m) => `${m.name}（${m.desc}）`).join('；')}`,
    `依赖（解析）：${p.dependencies.slice(0, 20).join('、')}`,
    `启动步骤（解析）：${p.setupSteps.join(' || ')}`,
    `访问入口（解析）：${p.accessEntry ?? '未识别'}`,
    `术语（解析）：${p.glossary.map((g) => `${g.term}：${g.meaning}`).join('；') || '无'}`,
    `后端接口（共 ${p.interfaces.length} 个，最多列 60 个）：\n${ifaceLines.join('\n') || '无'}`,
    `前端页面（共 ${p.frontendPages.length} 个，最多列 30 个）：\n${pageLines.join('\n') || '无'}`,
    `源码线索（导入时扫描命中）：${p.codeEvidence.length > 0 ? Array.from(new Set(p.codeEvidence.map((e) => `${e.topic}(${e.term})`))).slice(0, 24).join('、') : '无'}`,
    `数据表（源码识别）：${p.dataTables.map((t) => t.name).join('、') || '无'}`,
    `已有业务链路（共 ${p.flows.length} 条）：${p.flows.map((f) => f.name).join('；') || '无'}`,
    `已有运维手册：${p.runbooks.map((r) => r.title).join('；') || '无'}`,
    `已有架构决策：${p.adrs.map((a) => `${a.code} ${a.title}`).join('；') || '无'}`,
    `近期提交（最多 10 条）：${p.changes.slice(0, 10).map((c) => `${c.changeNo} ${c.summary}`).join('；') || '无'}`,
  ].join('\n');
}

const SYSTEM_PROMPT = `你是一位资深架构师，正在帮助团队把导入的代码仓库整理成结构化项目档案。
请根据用户提供的项目解析摘要，补全以下字段，并只输出一个 JSON 对象（不要 Markdown 代码块、不要解释文字）。

JSON 结构：
{
  "description": "项目一句话描述（80字以内，说明解决什么问题、服务谁）",
  "glossary": [{"term": "术语", "meaning": "含义"}],
  "dependencies": ["依赖名 版本或用途"],
  "setupSteps": ["一步一条可执行的启动/部署步骤"],
  "accessEntry": "访问入口地址（没有就留空字符串）",
  "architecture": "架构说明（分层与调用关系，150字以内）",
  "adrs": [{"code": "ADR-001", "title": "决策标题", "decision": "决策内容", "reason": "原因"}],
  "flows": [{"id": "flow-1", "name": "链路名", "summary": "一句话说明", "steps": [{"label": "环节", "desc": "做什么", "interfaceId": "对应接口编号（没有就省略）"}]}],
  "runbooks": [{"id": 1, "title": "手册标题", "category": "部署|监控|故障|备份", "content": "Markdown 正文", "severity": "高|中|低", "owner": "负责人/待确认"}]
}

硬性要求：
1. 只能基于摘要中出现的事实推断，禁止编造不存在的接口、命令、端口、人名；不确定的内容标注「待确认」。
2. interfaceId 必须来自摘要里真实存在的接口编号，不要新造。
3. glossary 至少 3 条（从接口/模块/技术栈/源码线索里提炼的业务或技术名词）；flows 给出 4~8 条，按业务域/前端路由分组或后端模块组织，覆盖项目主要业务，不要只写 2 条；已有的自动生成链路可作为参考，不要丢弃。
4. runbooks 至少 2 条（部署/本地启动、故障排查或发布回滚）。
5. adrs 2~4 条。`;

/**
 * 从模型输出里提取 JSON 对象，带多级容错：
 * 严格解析 → 修复字符串内裸换行/控制字符与尾随逗号 → 补全被截断的 JSON → 正则逐字段兜底。
 * 大模型在长输出里经常漏转义或中途截断，直接 JSON.parse 会整段失败导致补全全丢。
 */
function extractJsonObject(text: string): unknown {
  let s = text.trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('模型没有返回 JSON 对象');
  const body = s.slice(start, end + 1);

  // 1) 严格解析
  try {
    return JSON.parse(body);
  } catch { /* 继续容错 */ }

  // 2) 修复：字符串值内的裸换行/制表符转义、尾随逗号
  try {
    const repaired = body
      // 只在双引号字符串内部把裸 \n \r \t 转成转义序列
      .replace(/"((?:\\.|[^"\\])*)"/g, (_m, inner: string) =>
        `"${inner.replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/\t/g, '\\t')}"`)
      // 去掉数组/对象里元素后的尾随逗号
      .replace(/,(\s*[\]}])/g, '$1');
    return JSON.parse(repaired);
  } catch { /* 继续容错 */ }

  // 3) 截断修复：找到最后一个完整字段后补齐剩余的 ] 和 }
  try {
    const fixed = closeTruncatedJson(body);
    if (fixed) {
      try { return JSON.parse(fixed); } catch { /* 继续兜底 */ }
    }
  } catch { /* 继续兜底 */ }

  // 4) 正则兜底：逐个提取能识别的数组字段，保证部分结果可用而非全丢
  const partial = salvageArrays(contentText(text));
  if (Object.keys(partial).length > 0) return partial;
  throw new Error('模型返回的 JSON 格式错误且无法修复');
}

/** 取原文（用于兜底提取） */
function contentText(text: string): string {
  return text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
}

/**
 * 尝试补全被截断的 JSON：按栈结构补齐未闭合的 ] } 与未完成的字符串/键值对。
 * 只做保守修复，避免把错误内容硬凑成合法 JSON。
 */
function closeTruncatedJson(s: string): string | null {
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inString) {
      if (escaped) { escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{' || ch === '[') stack.push(ch);
    else if (ch === '}' || ch === ']') stack.pop();
  }
  let out = s;
  if (inString) out += '"';
  // 若结尾停在逗号或冒号后，补一个占位值
  if (/[,:]\s*$/.test(out)) out += 'null';
  for (let i = stack.length - 1; i >= 0; i--) {
    out += stack[i] === '{' ? '}' : ']';
  }
  return out;
}

/** 正则兜底：从文本里抠出 description 与几个已知的 JSON 数组字段 */
function salvageArrays(s: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const dm = /"description"\s*:\s*"((?:\\.|[^"\\])*)"/.exec(s);
  if (dm) out.description = dm[1].replace(/\\n/g, '\n').replace(/\\"/g, '"');
  for (const key of ['glossary', 'dependencies', 'setupSteps', 'adrs', 'flows', 'runbooks']) {
    const km = new RegExp(`"${key}"\\s*:\\s*(\\[[\\s\\S]*?\\])`).exec(s);
    if (!km) continue;
    try {
      const arr = JSON.parse(km[1].replace(/,(\s*\])/g, '$1'));
      if (Array.isArray(arr) && arr.length > 0) out[key] = arr;
    } catch { /* 单个字段解析失败就跳过 */ }
  }
  return out;
}

function asStringArray(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const arr = v.map((x) => String(x ?? '').trim()).filter(Boolean);
  return arr.length > 0 ? arr.slice(0, 30) : undefined;
}

function asString(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim();
  return s ? s : undefined;
}

function sanitize(raw: unknown, preview: ImportPreview): EnrichPatch {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const patch: EnrichPatch = {};

  const desc = asString(o.description);
  if (desc) patch.description = desc.slice(0, 240);

  const arch = asString(o.architecture);
  if (arch) patch.architecture = arch.slice(0, 600);

  const access = asString(o.accessEntry);
  if (access) patch.accessEntry = access.slice(0, 200);

  const deps = asStringArray(o.dependencies);
  if (deps) patch.dependencies = deps;

  const steps = asStringArray(o.setupSteps);
  if (steps) patch.setupSteps = steps.slice(0, 8);

  if (Array.isArray(o.glossary)) {
    const g = (o.glossary as Array<Record<string, unknown>>)
      .map((x) => ({ term: String(x?.term ?? '').trim(), meaning: String(x?.meaning ?? '').trim() }))
      .filter((x) => x.term && x.meaning)
      .slice(0, 20);
    if (g.length > 0) patch.glossary = g;
  }

  if (Array.isArray(o.adrs)) {
    const adrs: AdrItem[] = (o.adrs as Array<Record<string, unknown>>)
      .map((x, i) => ({
        code: String(x?.code ?? `ADR-${String(i + 1).padStart(3, '0')}`).trim(),
        title: String(x?.title ?? '').trim(),
        decision: String(x?.decision ?? '').trim(),
        reason: String(x?.reason ?? '').trim(),
      }))
      .filter((x) => x.title && x.decision)
      .slice(0, 6);
    if (adrs.length > 0) patch.adrs = adrs;
  }

  const validIds = new Set(preview.interfaces.map((a) => a.interfaceId));
  if (Array.isArray(o.flows)) {
    const flows: BusinessFlow[] = (o.flows as Array<Record<string, unknown>>)
      .map((x, i) => {
        const stepsRaw = Array.isArray(x?.steps) ? (x.steps as Array<Record<string, unknown>>) : [];
        return {
          id: String(x?.id ?? `flow-ai-${i + 1}`),
          name: String(x?.name ?? '').trim(),
          summary: String(x?.summary ?? '').trim(),
          steps: stepsRaw
            .map((s) => ({
              label: String(s?.label ?? '').trim(),
              desc: String(s?.desc ?? '').trim(),
              interfaceId: validIds.has(String(s?.interfaceId ?? '')) ? String(s.interfaceId) : undefined,
            }))
            .filter((s) => s.label)
            .slice(0, 10),
        };
      })
      .filter((f) => f.name && f.steps.length > 0)
      .slice(0, 10);
    if (flows.length > 0) patch.flows = flows;
  }

  if (Array.isArray(o.runbooks)) {
    const allowedCat = new Set(['部署', '监控', '故障', '备份']);
    const allowedSev = new Set(['高', '中', '低']);
    const runbooks: OpsRunbook[] = (o.runbooks as Array<Record<string, unknown>>)
      .map((x, i) => {
        const cat = String(x?.category ?? '部署');
        const sev = String(x?.severity ?? '中');
        return {
          id: i + 1,
          title: String(x?.title ?? '').trim(),
          category: (allowedCat.has(cat) ? cat : '部署') as OpsRunbook['category'],
          content: String(x?.content ?? '').trim(),
          severity: (allowedSev.has(sev) ? sev : '中') as OpsRunbook['severity'],
          owner: String(x?.owner ?? 'AI 分析').trim() || 'AI 分析',
          updatedAt: new Date().toISOString().slice(0, 19),
        };
      })
      .filter((r) => r.title && r.content)
      .slice(0, 5);
    if (runbooks.length > 0) patch.runbooks = runbooks;
  }

  return patch;
}

/** 调用大模型对导入预览做一次分析补全（不使用工具，单轮 JSON 输出；经后端代理，Key 不出服务端） */
export async function analyzeProjectWithAgent(
  cfg: AgentConfig,
  preview: ImportPreview,
  signal?: AbortSignal,
): Promise<EnrichPatch> {
  if (!isAgentConfigured(cfg)) {
    throw new Error('尚未配置可用的大模型，请联系管理员在「系统维护 → 智能体设置」中添加模型');
  }
  const { text: content } = await completeChatOnce({
    config: cfg,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: buildProjectDigest(preview) },
    ],
    signal,
  });
  if (!content.trim()) throw new Error('模型没有返回内容');
  const parsed = extractJsonObject(content);
  const patch = sanitize(parsed, preview);
  if (Object.keys(patch).length === 0) throw new Error('模型返回的 JSON 中没有可用的档案字段');
  return patch;
}
