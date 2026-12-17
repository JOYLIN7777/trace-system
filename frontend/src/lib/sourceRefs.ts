/**
 * 引用归因（源码出处）工具：
 * - 工具执行结果把命中的源码文件/行号收集成 SourceCitation；
 * - 回答里的「文件路径:行号」会被渲染成可点击的站内链接，点开直达源码线索页对应行并高亮；
 * - 回答下方同时给出去重后的「源码出处」列表（file:line）。
 */
export interface SourceCitation {
  /** 源码相对路径（如 src/main/java/com/example/Demo.java） */
  file: string;
  /** 行号（从 1 开始；接口档案的 sourceFile 可能没有行号） */
  line?: number;
  /** 命中行上下文片段 */
  snippet?: string;
  /** 命中的关键词（如 SM4 / 国密） */
  term?: string;
  /** 展示标签（默认 file:line） */
  label?: string;
  /** 点击跳转的站内地址（默认按项目源码线索页 file/line 生成） */
  route?: string;
  /** 所属项目编码 */
  projectCode?: string;
}

/** 生成源码线索页定位链接（ProjectCode 页支持 ?file=&line= 高亮对应行） */
export function buildSourceRoute(projectCode: string | null | undefined, ref: { file: string; line?: number; topic?: string }): string {
  const params = new URLSearchParams();
  if (ref.topic) params.set('topic', ref.topic);
  params.set('file', ref.file);
  if (ref.line) params.set('line', String(ref.line));
  const base = projectCode ? `/projects/${projectCode}/code` : '/';
  return `${base}?${params.toString()}`;
}

/** 源码出处的展示标签 */
export function sourceRefLabel(ref: Pick<SourceCitation, 'file' | 'line' | 'label'>): string {
  if (ref.label && !ref.label.includes('/')) return ref.label;
  const file = ref.file || ref.label || '';
  return ref.line ? `${file}:${ref.line}` : file;
}

/** 去重（file + line）并限制条数 */
export function dedupeSourceRefs(refs: SourceCitation[], limit = 12): SourceCitation[] {
  const seen = new Set<string>();
  const out: SourceCitation[] = [];
  for (const r of refs) {
    if (!r || !r.file) continue;
    const key = `${r.file}:${r.line ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
    if (out.length >= limit) break;
  }
  return out;
}

/** 合并两组源码出处（保持顺序、去重、限量） */
export function mergeSourceRefs(a: SourceCitation[], b: SourceCitation[], limit = 12): SourceCitation[] {
  return dedupeSourceRefs([...a, ...b], limit);
}

// 扩展名按「长的在前」排列（tsx 在 ts 前、jsx 在 js 前、kts 在 kt 前、html 在 h 前等），避免被短扩展名截断
const SOURCE_FILE_RE = /([A-Za-z0-9_@./\\-]+\.(?:java|kts|kt|tsx|ts|jsx|mjs|cjs|js|vue|py|go|rb|php|cpp|cc|cs|css|c|h|html|xml|yml|yaml|sql|json|properties|scss|less|md))(?::(\d+))?/g;

function basename(p: string): string {
  const s = p.replace(/\\/g, '/');
  const i = s.lastIndexOf('/');
  return i >= 0 ? s.slice(i + 1) : s;
}

/** 在已收集的出处里找到与文本中文件名匹配的一条 */
function findMatchingRef(file: string, line: number | undefined, refs: SourceCitation[]): SourceCitation | null {
  const f = file.replace(/\\/g, '/');
  const base = basename(f);
  const candidates = refs.filter((r) => {
    const rf = r.file.replace(/\\/g, '/');
    if (rf === f) return true;
    if (rf.endsWith(`/${f}`) || f.endsWith(`/${rf}`)) return true;
    return basename(rf) === base;
  });
  if (candidates.length === 0) return null;
  // 文本与出处都带行号时要求行号一致（避免把 A.java:10 链到 A.java:20）
  if (line) {
    const exact = candidates.find((r) => r.line === line);
    if (exact) return exact;
    const noLine = candidates.find((r) => !r.line);
    if (noLine) return { ...noLine, line };
    return null;
  }
  return candidates.find((r) => r.line) ?? candidates[0];
}

function refRoute(ref: SourceCitation, projectCode: string | null | undefined, fallbackLine?: number): string {
  if (ref.route) return ref.route;
  return buildSourceRoute(ref.projectCode ?? projectCode, { file: ref.file, line: ref.line ?? fallbackLine });
}

/** 把一段纯文本里的「文件:行号」替换为 Markdown 站内链接（只替换能在出处列表里找到的） */
function linkifyPlain(segment: string, refs: SourceCitation[], projectCode: string | null | undefined): string {
  if (!segment) return segment;
  return segment.replace(SOURCE_FILE_RE, (match, file: string, lineStr?: string) => {
    const line = lineStr ? Number(lineStr) : undefined;
    const ref = findMatchingRef(file, line, refs);
    if (!ref) return match;
    return `[${match}](${refRoute(ref, projectCode, line)})`;
  });
}

/**
 * 回答文本 → 行内可点击源码链接（Markdown 语法）。
 * 只处理能在 refs 中找到出处的文件名；代码块（```）和已有 Markdown 链接原样保留；
 * 行内代码 `Demo.java:42` 命中出处时去掉反引号改写成链接，方便直接点击。
 */
export function linkifySourceRefs(text: string, refs: SourceCitation[], projectCode: string | null | undefined): string {
  if (!text || !refs || refs.length === 0) return text;
  const tokenRe = /(```[\s\S]*?```|`[^`\n]+`|\[[^\]]+\]\([^)\s]+\))/g;
  let out = '';
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(text)) !== null) {
    if (m.index > last) out += linkifyPlain(text.slice(last, m.index), refs, projectCode);
    const tok = m[0];
    if (tok.startsWith('```') || tok.startsWith('[')) {
      out += tok;
    } else {
      const inner = tok.slice(1, -1);
      let linked = false;
      if (inner && inner.length <= 240 && !/\s/.test(inner)) {
        const replaced = linkifyPlain(inner, refs, projectCode);
        if (replaced !== inner && !replaced.includes('`')) {
          out += replaced;
          linked = true;
        }
      }
      if (!linked) out += tok;
    }
    last = m.index + tok.length;
  }
  if (last < text.length) out += linkifyPlain(text.slice(last), refs, projectCode);
  return out;
}
