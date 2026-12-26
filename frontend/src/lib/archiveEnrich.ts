/**
 * 智能体辅助分析补全：把导入解析出的项目摘要交给通用Agent平台的结构化任务（archive-structurer），
 * 让它补全项目描述、术语表、依赖、启动步骤、架构决策、业务链路与运维手册。
 * 输出严格 JSON；解析失败或字段类型不对时忽略对应字段，不覆盖已有解析结果（除非模型给出更完整内容）。
 */
import { runPlatformTask } from '@/lib/agent';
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

function clipLine(s: string, max: number): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

/** 按整行装入预算，避免把接口编号或指引从中间截断 */
function takeWholeLines(lines: string[], budget: number, unitLabel: string): string {
  if (lines.length === 0) return '无';
  if (budget <= 0) return `（共 ${lines.length} 条，因篇幅所限省略）`;
  const picked: string[] = [];
  let used = 0;
  for (const line of lines) {
    const next = used + line.length + (picked.length > 0 ? 1 : 0);
    if (next > budget) break;
    picked.push(line);
    used = next;
  }
  const omitted = lines.length - picked.length;
  const suffix = omitted > 0 ? `\n（其余 ${omitted} ${unitLabel}因篇幅省略）` : '';
  return (picked.join('\n') || '（无完整条目可列）') + suffix;
}

/** 构造项目摘要并限制在 maxChars 内，优先保留基础信息、模块、技术栈、数据表与前若干关键接口 */
function buildProjectDigest(p: ImportPreview, maxChars = 5800): string {
  const evidence = Array.from(new Set(p.codeEvidence.map((e) => `${e.topic}(${e.term})`))).slice(0, 24);
  const coreLines = [
    `项目名称：${clipLine(p.projectName, 100)}`,
    `项目编码：${clipLine(p.projectCode, 60)}`,
    `来源：${clipLine(p.sourceType === 'github' ? 'GitHub ' + p.sourceUrl : p.sourceUrl, 180)}`,
    `描述（解析）：${clipLine(p.description, 300)}`,
    `技术栈：${p.techStack.slice(0, 20).map((t) => clipLine(t, 40)).join(' / ') || '未识别'}`,
    `模块：${p.modules.slice(0, 20).map((m) => `${clipLine(m.name, 40)}（${clipLine(m.desc, 50)}）`).join('；') || '无'}`,
    `依赖（解析）：${p.dependencies.slice(0, 20).map((d) => clipLine(d, 50)).join('、') || '无'}`,
    `启动步骤（解析）：${p.setupSteps.slice(0, 8).map((s) => clipLine(s, 90)).join(' || ') || '无'}`,
    `访问入口（解析）：${clipLine(p.accessEntry ?? '未识别', 120)}`,
    `术语（解析）：${p.glossary.slice(0, 15).map((g) => `${clipLine(g.term, 30)}：${clipLine(g.meaning, 60)}`).join('；') || '无'}`,
    `数据表（源码识别，共 ${p.dataTables.length} 张）：${p.dataTables.slice(0, 80).map((t) => clipLine(t.name, 50)).join('、') || '无'}`,
    `源码线索：${evidence.join('、') || '无'}`,
    `已有业务链路（共 ${p.flows.length} 条）：${p.flows.slice(0, 16).map((f) => clipLine(f.name, 40)).join('；') || '无'}`,
    `已有运维手册：${p.runbooks.slice(0, 12).map((r) => clipLine(r.title, 40)).join('；') || '无'}`,
    `已有架构决策：${p.adrs.slice(0, 12).map((a) => `${clipLine(a.code, 20)} ${clipLine(a.title, 40)}`).join('；') || '无'}`,
    `近期提交：${p.changes.slice(0, 8).map((c) => `${clipLine(c.changeNo, 30)} ${clipLine(c.summary, 60)}`).join('；') || '无'}`,
  ];
  let coreText = coreLines.join('\n');
  if (coreText.length > 3000) {
    const cut = coreText.lastIndexOf('\n', 3000);
    coreText = coreText.slice(0, cut > 0 ? cut : 3000) + '\n（基础信息部分过长，已截断）';
  }

  const ifaceHeader = `后端接口（共 ${p.interfaces.length} 个，列出前若干条；interfaceId 只能引用下列编号）：\n`;
  const pageHeader = `\n前端页面（共 ${p.frontendPages.length} 个）：\n`;
  const remain = Math.max(0, maxChars - coreText.length - ifaceHeader.length - pageHeader.length);
  const ifaceBudget = Math.floor(remain * 0.65);
  const pageBudget = remain - ifaceBudget;

  const ifaceLines = p.interfaces.slice(0, 80).map(
    (a) => `- ${clipLine(a.interfaceId, 40)} ${a.method} ${clipLine(a.path, 80)} | ${clipLine(a.name, 40)} | ${clipLine(a.module, 30)} | ${clipLine(a.summary, 50)}`,
  );
  const pageLines = p.frontendPages.slice(0, 40).map(
    (pg) => `- ${clipLine(pg.path, 60)}（${clipLine(pg.name, 30)}）→ ${pg.apis.slice(0, 5).map((a) => `${a.method} ${clipLine(a.path, 60)}`).join('；') || '无调用'}`,
  );

  return `${coreText}\n${ifaceHeader}${takeWholeLines(ifaceLines, ifaceBudget, '条接口')}${pageHeader}${takeWholeLines(pageLines, pageBudget, '个页面')}`;
}

/** 核心规则合并进 input（平台 archive-structurer 仅有简短 JSON 系统提示），总长控制在 1200 字内 */
const ENRICH_INSTRUCTION = `你是资深架构师，请根据下方「项目解析摘要」补全项目档案。只输出一个 JSON 对象，不要 Markdown 代码块或解释文字。
字段要求：
- description：字符串，项目一句话描述（80字内，说明解决什么问题、服务谁）。
- glossary：数组 [{term, meaning}]，至少3条从接口/模块/技术栈/源码线索提炼的术语。
- dependencies：字符串数组，「依赖名 版本或用途」。
- setupSteps：字符串数组，一步一条可执行的启动/部署步骤（最多8条）。
- accessEntry：字符串，访问入口地址（没有则留空字符串）。
- architecture：字符串，分层与调用关系说明（150字内）。
- adrs：数组 [{code, title, decision, reason}]，2~4条架构决策（code 形如 ADR-001）。
- flows：数组 [{id, name, summary, steps:[{label, desc, interfaceId}]}]，4~8条业务链路，按业务域/前端路由或后端模块组织，覆盖主要业务；已有自动生成链路可作参考，不要丢弃。
- runbooks：数组 [{id(数字), title, category, content, severity, owner}]，至少2条（本地启动/部署、故障排查或发布回滚）；category 只能是「部署」「监控」「故障」「备份」之一，severity 只能是「高」「中」「低」之一，content 为 Markdown 正文。
硬性要求：
1. 只能基于摘要事实合理推断，禁止编造不存在的接口、命令、端口、人名；不确定的内容标注「待确认」。
2. steps.interfaceId 必须来自摘要中真实存在的接口编号，没有对应接口就省略 interfaceId 字段，不要新造。
3. 已有的术语、链路、手册内容可保留并补充；owner 不确定时填「待确认」或「AI 分析」。`;

/** 仅使用平台支持的安全 JSON Schema 子集（type / properties / items），与 sanitize 字段一致 */
const ENRICH_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    description: { type: 'string' },
    glossary: {
      type: 'array',
      items: {
        type: 'object',
        properties: { term: { type: 'string' }, meaning: { type: 'string' } },
      },
    },
    dependencies: { type: 'array', items: { type: 'string' } },
    setupSteps: { type: 'array', items: { type: 'string' } },
    accessEntry: { type: 'string' },
    architecture: { type: 'string' },
    adrs: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          code: { type: 'string' },
          title: { type: 'string' },
          decision: { type: 'string' },
          reason: { type: 'string' },
        },
      },
    },
    flows: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          summary: { type: 'string' },
          steps: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                desc: { type: 'string' },
                interfaceId: { type: 'string' },
              },
            },
          },
        },
      },
    },
    runbooks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'number' },
          title: { type: 'string' },
          category: { type: 'string' },
          content: { type: 'string' },
          severity: { type: 'string' },
          owner: { type: 'string' },
        },
      },
    },
  },
};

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

/** 调用通用Agent平台结构化任务对导入预览做一次分析补全（agentId=archive-structurer，独立运行、纯 JSON 输出） */
export async function analyzeProjectWithAgent(
  preview: ImportPreview,
  signal?: AbortSignal,
): Promise<EnrichPatch> {
  const rawInput = `${ENRICH_INSTRUCTION}\n\n=== 项目解析摘要 ===\n${buildProjectDigest(preview, 5800)}`;
  const input = rawInput.length > 7600 ? rawInput.slice(0, 7600) : rawInput;
  const { result } = await runPlatformTask({
    input,
    outputSchema: ENRICH_OUTPUT_SCHEMA,
    taskType: 'archive-enrich',
    signal,
  });
  if (result === undefined || result === null || result === '') throw new Error('模型没有返回内容');
  const parsed = typeof result === 'string' ? extractJsonObject(result) : result;
  const patch = sanitize(parsed, preview);
  if (Object.keys(patch).length === 0) throw new Error('模型返回的 JSON 中没有可用的档案字段');
  return patch;
}
