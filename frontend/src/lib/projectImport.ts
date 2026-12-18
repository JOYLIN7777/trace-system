/**
 * 项目导入与源码分析（纯前端，浏览器本地完成）：
 * 1) GitHub 地址导入：GitHub REST API + raw.githubusercontent 读取仓库信息、文件树、README、Controller、前端源码与最近提交；
 * 2) 本地文件夹导入：webkitdirectory 本地扫描（不上传代码），分析后端 Spring Controller / DTO 字段与前端页面 / 路由 / API 调用；
 * 3) 自动补全项目档案：技术栈、模块、依赖、启动步骤、访问入口、架构说明、术语、ADR、业务链路、运维手册、前端页面；
 * 4) 前后端关联：把前端 API 调用匹配到后端接口（填充「被谁调用」），未匹配的单独登记为前端调用。
 */
import { getAllProjects } from '@/lib/projectStore';
import {
  buildDbConfig, dataTablesFromInspect, inspectDatabase, isDatasourceConfigPath,
  maskDbUrl, parseDatasourceEnvs,
} from '@/lib/dbInspect';
import type {
  AdrItem, ArchitectureChain, BusinessFlow, BusinessFlowStep, ChangeRecord, ChangeType, CodeEvidence,
  DataTableArchive, FieldDictItem,
  FrontendApiCall, FrontendPageArchive, HttpMethod, InterfaceArchive, ModuleItem, OpsRunbook, ProjectDbConfig,
} from '@/types';

export type ImportSourceType = 'github' | 'local' | 'svn';

export interface ImportPreview {
  sourceType: ImportSourceType;
  sourceUrl: string;
  projectCode: string;
  projectName: string;
  description: string;
  owner: string;
  techStack: string[];
  modules: ModuleItem[];
  setupSteps: string[];
  dependencies: string[];
  accessEntry?: string;
  glossary: Array<{ term: string; meaning: string }>;
  adrs: AdrItem[];
  architecture?: string;
  chains: ArchitectureChain[];
  interfaces: InterfaceArchive[];
  changes: ChangeRecord[];
  flows: BusinessFlow[];
  runbooks: OpsRunbook[];
  frontendPages: FrontendPageArchive[];
  /** 源码线索：导入时扫描源码得到的关键词命中证据（国密/加密/鉴权/数据源等） */
  codeEvidence: CodeEvidence[];
  /** 数据表：优先连接代码数据库读取，失败回退 Entity / SQL 识别 */
  dataTables: DataTableArchive[];
  /** 数据表读取说明（已连接数据库 / 连接失败回退源码推断） */
  dbNote?: string;
  /** 解析到的数据库配置（架构页可用于重新同步） */
  dbConfig?: ProjectDbConfig;
  /** 仓库补充信息（star / 语言 / 默认分支等） */
  repoInfo?: { fullName: string; language: string; stars: number; defaultBranch: string; htmlUrl: string };
  /** 解析摘要 */
  stats?: { backendFiles: number; frontendFiles: number; routes: number; apiCalls: number; codeEvidence?: number };
  /** 本地导入时检测到的版本库类型与同步说明（git / svn） */
  vcsType?: 'git' | 'svn' | 'none';
  vcsNote?: string;
}

/** 把项目名转成合法且不重复的项目编码 */
export function slugifyProjectCode(name: string): string {
  let c = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  if (!c || !/^[a-z0-9]/.test(c)) c = `project-${Math.random().toString(36).slice(2, 6)}`;
  if (c.length < 2) c = `${c}-app`;
  const used = new Set(getAllProjects().map((p) => p.projectCode));
  if (!used.has(c)) return c;
  let i = 2;
  while (used.has(`${c}-${i}`)) i++;
  return `${c}-${i}`;
}

// ---------- 通用工具 ----------

import { readSqliteTable, type SqliteValue } from '@/lib/sqliteLite';

const IGNORED_DIRS = new Set([
  'node_modules', '.git', '.svn', '.hg', 'target', 'dist', 'build', 'out', '.idea', '.vscode',
  '.next', '.nuxt', 'coverage', 'vendor', '.gradle', '.mvn', '__pycache__', '.venv', 'venv', 'bin', 'obj',
]);

function normalizeSlashes(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+/g, '/');
}

function baseName(p: string): string {
  return p.split('/').pop() ?? p;
}

function dirName(p: string): string {
  const parts = p.split('/');
  parts.pop();
  return parts.join('/');
}

// ---------- 技术栈 / 模块 ----------

const TECH_BY_PATH: Array<{ re: RegExp; tech: string }> = [
  { re: /(^|\/)pom\.xml$/, tech: 'Java' },
  { re: /(^|\/)build\.gradle(\.kts)?$/, tech: 'Gradle' },
  { re: /(^|\/)package\.json$/, tech: 'Node.js' },
  { re: /\.(tsx|jsx)$/, tech: 'React' },
  { re: /\.vue$/, tech: 'Vue' },
  { re: /\.ts$/, tech: 'TypeScript' },
  { re: /(^|\/)requirements\.txt$|(^|\/)pyproject\.toml$/, tech: 'Python' },
  { re: /(^|\/)go\.mod$/, tech: 'Go' },
  { re: /(^|\/)Cargo\.toml$/, tech: 'Rust' },
  { re: /(^|\/)Dockerfile$|docker-compose\.ya?ml$/, tech: 'Docker' },
  { re: /(^|\/)vite\.config\./, tech: 'Vite' },
];

function detectTechStack(paths: string[], hints: string[] = []): string[] {
  const set = new Set<string>();
  const joined = paths.join('\n').toLowerCase();
  for (const r of TECH_BY_PATH) {
    if (paths.some((p) => r.re.test(p))) set.add(r.tech);
  }
  if (/(^|\/)pom\.xml|application\.ya?ml|application\.properties|@springbootapplication/.test(joined) && set.has('Java')) {
    set.add('Spring Boot');
  }
  for (const h of hints) {
    const t = h.trim();
    if (t) set.add(t);
  }
  if (set.has('React') && set.has('Node.js')) set.delete('Node.js');
  if (set.has('Vue') && set.has('Node.js')) set.delete('Node.js');
  return Array.from(set).slice(0, 10);
}

function detectModules(paths: string[]): ModuleItem[] {
  const count = new Map<string, number>();
  for (const p of paths) {
    const parts = p.split('/').filter(Boolean);
    if (parts.length < 2) continue;
    const top = parts[0];
    if (IGNORED_DIRS.has(top)) continue;
    count.set(top, (count.get(top) ?? 0) + 1);
  }
  return Array.from(count.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([name, n]) => ({ name, desc: `顶层目录，共 ${n} 个文件`, owner: '' }));
}

// ---------- Java / Spring 解析 ----------

interface ParsedEndpoint {
  controller: string;
  method: HttpMethod;
  path: string;
  name: string;
  summary: string;
  detail: string;
  fields: FieldDictItem[];
  calls: string[];
  module: string;
  prefix: string;
}

const HTTP_MAP: Record<string, HttpMethod> = { Get: 'GET', Post: 'POST', Put: 'PUT', Delete: 'DELETE', Patch: 'PATCH' };
const SKIP_PARAM_TYPES = new Set([
  'HttpServletRequest', 'HttpServletResponse', 'HttpSession', 'Principal', 'Authentication',
  'Model', 'ModelMap', 'BindingResult', 'Errors', 'Locale', 'WebRequest', 'UriComponentsBuilder',
]);

function balanced(text: string, openIdx: number): [string, number] {
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = openIdx; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return [text.slice(openIdx + 1, i), i];
    }
  }
  return [text.slice(openIdx + 1), text.length - 1];
}

function firstString(args: string): string {
  const m = /"([^"]*)"/.exec(args ?? '');
  return m ? m[1] : '';
}

function cleanJavadoc(raw: string): string {
  if (!raw) return '';
  const body = raw.trim().replace(/^\s*\/\*\*?/, '').replace(/\*\/\s*$/, '');
  return body
    .split(/\r?\n/)
    .map((ln) => ln.replace(/^\s*\*\s?/, '').trim())
    .filter((ln) => ln && !ln.startsWith('@'))
    .join(' ')
    .trim();
}

function lastJavadoc(seg: string): string {
  const all = seg.match(/\/\*\*[\s\S]*?\*\//g);
  return all && all.length > 0 ? cleanJavadoc(all[all.length - 1]) : '';
}

function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  let inStr = false;
  for (const ch of s) {
    if (ch === '"') inStr = !inStr;
    if (!inStr) {
      if (ch === '<' || ch === '(') depth++;
      else if (ch === '>' || ch === ')') depth = Math.max(0, depth - 1);
      else if (ch === ',' && depth === 0) {
        if (cur.trim()) out.push(cur.trim());
        cur = '';
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** 读取成对括号内的内容（支持单/双引号、模板字符串与注释），返回 [内容, 右括号下标] */
function readBalanced(text: string, openIdx: number, open = '(', close = ')'): [string, number] {
  let depth = 0;
  let quote = '';
  let esc = false;
  for (let i = openIdx; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') {
      const nl = text.indexOf('\n', i);
      if (nl < 0) break;
      i = nl;
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) break;
      i = end + 1;
      continue;
    }
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return [text.slice(openIdx + 1, i), i];
    }
  }
  return [text.slice(openIdx + 1), text.length - 1];
}

/** 顶层逗号拆分（引号/模板字符串与括号嵌套内的逗号不拆） */
function splitTopArgs(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  let quote = '';
  let esc = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      cur += ch;
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{' || ch === '<') depth++;
    else if (ch === ')' || ch === ']' || ch === '}' || ch === '>') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** 去掉 JS/TS 行注释与块注释（保留字符串/模板字符串内容），避免注释掉的示例代码被当成真实调用/路由 */
function stripJsComments(src: string): string {
  let out = '';
  let quote = '';
  let esc = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      out += ch;
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i);
      if (nl < 0) break;
      i = nl - 1;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) break;
      i = end + 1;
      continue;
    }
    out += ch;
  }
  return out;
}

/** 解析表达式里的字符串/模板字面量：整体是字面量时取整段；拼接表达式（如 defaultPort + `/x`）取第一个字面量 */
function firstLiteralInExpr(expr: string): string | null {
  const e = (expr ?? '').trim();
  if (!e) return null;
  const direct = /^(["'`])([\s\S]*)\1$/.exec(e);
  if (direct) return direct[2];
  const any = /(["'`])((?:\\.|(?!\1)[^\\])*?)\1/.exec(e);
  return any ? any[2] : null;
}

/**
 * 从 Java 类（DTO / Entity / VO）中提取字段，用于展开 @RequestBody / 查询对象参数。
 * 支持普通 class（private/protected/public 字段 + Javadoc + @Schema/@ApiModelProperty 注释）
 * 与 record（构造参数列表），并返回父类名（extends）供调用方合并继承字段。
 */
function parseJavaClass(src: string): { fields: FieldDictItem[]; parent?: string } {
  const out: FieldDictItem[] = [];
  // record XxxDTO(String a, @Schema(description = "b") Integer b) { ... }
  const recMatch = /\brecord\s+(\w+)\s*\(/.exec(src);
  if (recMatch) {
    const openIdx = recMatch.index + recMatch[0].length - 1;
    let depth = 0;
    let endIdx = -1;
    for (let i = openIdx; i < src.length; i++) {
      if (src[i] === '(') depth++;
      else if (src[i] === ')') {
        depth--;
        if (depth === 0) {
          endIdx = i;
          break;
        }
      }
    }
    if (endIdx > openIdx) {
      const header = src.slice(openIdx + 1, endIdx);
      for (const part of splitTop(header)) {
        const p = part.replace(/\s+/g, ' ').trim();
        if (!p) continue;
        const anns = Array.from(p.matchAll(/@\w+(?:\([^)]*\))?/g)).map((m) => m[0]).join(' ');
        const stripped = p.replace(/@\w+(?:\([^)]*\))?/g, ' ').trim();
        const tokens = stripped.split(/\s+/);
        if (tokens.length < 2) continue;
        const type = tokens.slice(0, -1).join(' ');
        const name = tokens[tokens.length - 1];
        if (!/^[A-Za-z_$][\w$]*$/.test(name)) continue;
        const required = /@NotNull|@NotBlank|@NotEmpty|required\s*=\s*true/.test(anns) || /^(int|long|double|float|boolean)$/.test(type);
        const descMatch = /@(?:Schema|ApiModelProperty)\(\s*(?:description\s*=\s*)?"([^"]*)"/.exec(anns);
        out.push({ name, type, required, description: descMatch ? descMatch[1] : '字段' });
        if (out.length >= 60) break;
      }
      return { fields: out };
    }
  }

  const open = src.indexOf('{');
  if (open < 0) return { fields: out };
  const head = src.slice(0, open);
  const clsMatch = /\b(?:class|enum)\s+\w+(?:<[^>]*>)?\s+extends\s+([A-Za-z_$][\w$]*)/.exec(head);
  const parent = clsMatch ? clsMatch[1] : undefined;
  const body = src.slice(open + 1);
  const re = /(?:\/\*\*([\s\S]*?)\*\/\s*)?((?:@\w+(?:\([^)]*\))?\s*)*)(?:private|protected|public)\s+(?!static\b)([\w<>\[\],.?\s]+?)\s+(\w+)\s*(?:=[^;]*)?;/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    const doc = m[1] ? cleanJavadoc(m[1]) : '';
    const anns = m[2] ?? '';
    const type = m[3].trim().replace(/\s+/g, ' ');
    const name = m[4];
    if (!name || name === 'serialVersionUID') continue;
    if (type.includes('class') || type.includes('interface') || type.length > 40) continue;
    const required =
      /@NotNull|@NotBlank|@NotEmpty|required\s*=\s*true/.test(anns) ||
      /^(int|long|double|float|boolean|Integer|Long|Double|Boolean|BigDecimal)$/.test(type);
    const descMatch = /@(?:Schema|ApiModelProperty)\(\s*(?:description\s*=\s*)?"([^"]*)"/.exec(anns);
    out.push({ name, type, required, description: descMatch ? descMatch[1] : doc || '字段' });
    if (out.length >= 60) break;
  }
  return { fields: out, parent };
}

/** 自定义对象类型判断（DTO / 实体等，需要展开成字段而不是当成单个普通参数） */
const SIMPLE_PARAM_TYPES = new Set([
  'String', 'Object', 'Map', 'List', 'Set', 'Collection', 'MultipartFile', 'HttpServletRequest',
  'HttpServletResponse', 'HttpSession', 'Principal', 'Authentication', 'Model', 'ModelMap', 'JsonNode',
  'JSONObject', 'Long', 'Integer', 'Double', 'Float', 'Boolean', 'BigDecimal', 'Date', 'LocalDate',
  'LocalDateTime', 'int', 'long', 'double', 'float', 'boolean', 'short', 'byte', 'char',
]);
const DTO_NAME_RE = /(DTO|Dto|VO|Vo|Req|Request|Query|Param|Command|Body|Entity|Model|DO|PO|Form|Filter|Criteria|Item|Info|View)$/;

function parseParams(paramText: string, dtoFields: Map<string, FieldDictItem[]>): FieldDictItem[] {
  const fields: FieldDictItem[] = [];
  if (!paramText.trim()) return fields;
  for (const raw of splitTop(paramText)) {
    const p = raw.replace(/\s+/g, ' ').trim();
    if (!p) continue;
    let kind = '';
    if (p.includes('@RequestBody')) kind = '请求体（@RequestBody）';
    else if (p.includes('@RequestPart')) kind = '上传分片（@RequestPart）';
    else if (p.includes('@PathVariable')) kind = '路径参数（@PathVariable）';
    else if (p.includes('@RequestHeader')) kind = '请求头（@RequestHeader）';
    else if (p.includes('@RequestParam')) kind = '查询参数（@RequestParam）';

    const stripped = p.replace(/@\w+(?:\([^)]*\))?/g, ' ').replace(/\bfinal\b/g, ' ').trim();
    const tokens = stripped.replace(/\.\.\./g, '[]').split(/\s+/);
    if (tokens.length < 2) continue;
    const ptype = tokens.slice(0, -1).join(' ');
    let pname = tokens[tokens.length - 1];
    if (SKIP_PARAM_TYPES.has(ptype)) continue;

    const named =
      /@(?:RequestParam|PathVariable|RequestPart|RequestHeader)\(\s*(?:name|value)\s*=\s*"([^"]+)"/.exec(p) ??
      /@(?:RequestParam|PathVariable|RequestPart|RequestHeader)\("([^"]+)"/.exec(p);
    if (named) pname = named[1];

    // 请求体 / 查询对象是自定义 DTO：展开成字段列表
    const simpleType = ptype.replace(/<.*>$/, '');
    if (dtoFields.has(simpleType)) {
      const expanded = dtoFields.get(simpleType)!;
      const isBody = kind.startsWith('请求体');
      expanded.forEach((f) => {
        // 说明只保留字段自身含义（去掉「请求体（@RequestBody） DTO.field:」这类与字段列重复的前缀）
        const own = f.description && f.description !== '字段' ? f.description.trim() : '';
        fields.push({
          name: f.name,
          type: f.type,
          required: isBody ? f.required : false,
          description: own || (isBody ? '' : kind ? kind.replace(/（.*?）/g, '') : ''),
        });
      });
      continue;
    }

    // 自定义对象（DTO / 实体）但未解析到字段定义：不要伪装成普通字段，明确标注为对象
    const looksLikeDto =
      /^[A-Z]/.test(simpleType) &&
      !SIMPLE_PARAM_TYPES.has(simpleType) &&
      (DTO_NAME_RE.test(simpleType) || !!kind);
    if (looksLikeDto) {
      const kindLabel = kind ? kind.replace(/（.*?）/g, '') : '参数';
      let required = !!kind && !kind.startsWith('请求头');
      if (/required\s*=\s*false|defaultValue/.test(p)) required = false;
      if (kind.startsWith('请求体')) required = true;
      fields.push({
        name: pname,
        type: ptype,
        required,
        description: `${kindLabel}对象 ${simpleType}（未在源码中找到该类字段定义）`,
      });
      continue;
    }

    let required = !!kind && !kind.startsWith('请求头');
    if (/required\s*=\s*false|defaultValue/.test(p)) required = false;
    if (kind.startsWith('请求体')) required = true;
    fields.push({ name: pname, type: ptype, required, description: kind ? kind.replace(/（.*?）/g, '') : '方法参数' });
  }
  return fields;
}

function parseController(
  src: string,
  controller: string,
  dtoFields: Map<string, FieldDictItem[]>,
): ParsedEndpoint[] {
  const out: ParsedEndpoint[] = [];
  const clsIdx = src.indexOf('public class');
  const head = clsIdx > 0 ? src.slice(0, clsIdx) : '';
  let classPath = '';
  const headMaps = Array.from(head.matchAll(/@RequestMapping\s*\(/g));
  if (headMaps.length > 0) {
    const m = headMaps[headMaps.length - 1];
    const [inner] = balanced(head, m.index! + m[0].length - 1);
    classPath = firstString(inner).replace(/\/+$/, '');
  }
  const calls: string[] = [];
  for (const m of src.matchAll(/private\s+final\s+([A-Z]\w+)\s+\w+\s*;/g)) {
    if (!calls.includes(m[1])) calls.push(m[1]);
  }

  const body = clsIdx > 0 ? src.slice(clsIdx) : src;
  const annRe = /@(Get|Post|Put|Delete|Patch|Request)Mapping\b/g;
  const declRe = /(?:public|protected|private)\s+(?:static\s+)?(?:final\s+)?[\w<>\[\],.? ]+?\s+(\w+)\s*\(/;
  let pos = 0;
  let prevEnd = 0;
  const prefix = controller.replace(/Controller$/, '').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 10) || 'API';

  while (true) {
    annRe.lastIndex = pos;
    const m = annRe.exec(body);
    if (!m) break;
    const kind = m[1];
    let end = m.index + m[0].length;
    let args = '';
    const rest = body.slice(end);
    const pm = /^\s*\(/.exec(rest);
    if (pm) {
      const [inner, closeIdx] = balanced(body, end + pm[0].length - 1);
      args = inner;
      end = closeIdx + 1;
    }
    const after = body.slice(end);
    const dm = declRe.exec(after);
    if (!dm) {
      pos = end;
      continue;
    }
    const declStart = end + dm.index;
    const seg = body.slice(end, declStart);
    if (/@(?:Get|Post|Put|Delete|Patch|Request)Mapping\b/.test(seg)) {
      pos = declStart;
      continue;
    }
    const preStart = Math.max(body.lastIndexOf('}', m.index), body.lastIndexOf(';', m.index), prevEnd - 1) + 1;
    const pre = body.slice(preStart, m.index);
    const annBlock = `${pre}\n${seg}`;

    const sigOpen = body.indexOf('(', end + dm.index + dm[0].length - 1);
    const [paramText, sigClose] = balanced(body, sigOpen);

    let method = HTTP_MAP[kind] as HttpMethod | undefined;
    if (kind === 'Request') {
      const rm = /RequestMethod\.(GET|POST|PUT|DELETE|PATCH)/.exec(args);
      method = (rm ? rm[1] : 'GET') as HttpMethod;
    }
    if (!method) {
      pos = sigClose;
      continue;
    }
    const sub = firstString(args);
    let fullPath = sub ? `${classPath}/${sub.replace(/^\/+/, '')}` : classPath;
    fullPath = fullPath.replace(/\/+/g, '/') || '/';

    const op = /@Operation\(\s*summary\s*=\s*"([^"]*)"/.exec(annBlock);
    const perm = /@RequirePermission\(([^)]*)\)/.exec(annBlock);
    const doc = lastJavadoc(annBlock);
    const methodName = dm[1];
    const name = ((op ? op[1].trim() : '') || doc.split('。')[0].trim() || methodName).replace(/[。.]+$/, '').slice(0, 60);
    const summary = doc || (op && op[1].trim()) || `${controller} 的 ${methodName} 接口`;

    const rules: string[] = [];
    if (doc && doc !== name) rules.push(doc);
    if (perm) rules.push(`权限：${perm[1].trim()}`);
    const fields = parseParams(paramText, dtoFields);
    if (fields.length > 0) rules.push(`参数：${fields.slice(0, 10).map((f) => `${f.name}（${f.required ? '必填' : '选填'}）`).join('、')}${fields.length > 10 ? ' 等' : ''}`);

    out.push({
      controller,
      method,
      path: fullPath,
      name: name.slice(0, 80),
      summary: summary.slice(0, 300),
      detail: rules.length > 0 ? rules.join('；') : '源码未附 Javadoc，规则待补充',
      fields,
      calls: calls.slice(0, 8),
      module: `${controller.replace(/Controller$/, '')} 模块`,
      prefix,
    });
    prevEnd = sigClose;
    pos = sigClose;
  }
  return out;
}

function buildInterfaces(endpoints: ParsedEndpoint[], sourceFiles: Map<string, string>, updatedAt: string, owner: string): InterfaceArchive[] {
  const counters = new Map<string, number>();
  return endpoints.map((ep, i) => {
    const n = (counters.get(ep.prefix) ?? 0) + 1;
    counters.set(ep.prefix, n);
    return {
      id: 1000 + i,
      interfaceId: `API-${ep.prefix}-${String(n).padStart(3, '0')}`,
      name: ep.name,
      path: ep.path,
      method: ep.method,
      module: ep.module,
      summary: ep.summary,
      detailRules: ep.detail,
      calls: ep.calls,
      calledBy: [],
      relatedTables: [],
      fields: ep.fields,
      owner,
      status: '使用中',
      updatedAt,
      sourceFile: sourceFiles.get(ep.controller),
    };
  });
}

// ---------- README 解析 ----------

export function extractSetupSteps(md: string): string[] {
  if (!md) return [];
  const lines = md.split(/\r?\n/);
  const steps: string[] = [];
  let sectionLevel = 0;
  let inCode = false;
  let buf: string[] = [];
  const flush = () => {
    if (buf.length > 0) {
      steps.push(buf.join('\n'));
      buf = [];
    }
  };
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      if (inCode) {
        inCode = false;
        flush();
      } else {
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      if (sectionLevel > 0) {
        const l = line.replace(/\s+$/, '');
        if (l.trim()) buf.push(l.trim());
      }
      continue;
    }
    const hm = /^(#{1,4})\s+(.*)$/.exec(line);
    if (hm) {
      const level = hm[1].length;
      if (sectionLevel > 0 && level > sectionLevel) {
        flush();
        continue;
      }
      flush();
      const matched = /启动|安装|运行|部署|quick\s*start|getting\s*started|setup|install|run/i.test(hm[2]);
      sectionLevel = matched ? level : 0;
    }
  }
  flush();
  return steps.filter((x) => x.length > 0).slice(0, 6);
}

function firstParagraph(md: string): string {
  if (!md) return '';
  const clean = md
    .replace(/^---[\s\S]*?---/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('![') && !l.startsWith('<') && !l.startsWith('```'));
  const para: string[] = [];
  for (const l of clean) {
    if (l.startsWith('-') || l.startsWith('*') || l.startsWith('|')) break;
    para.push(l.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*`_>]/g, ''));
    if (para.join(' ').length > 120) break;
  }
  return para.join(' ').slice(0, 200);
}

/** 取 README 的一级标题作为项目名（去掉 Markdown 修饰，过长或空则忽略） */
function readmeTitle(md: string): string | undefined {
  if (!md) return undefined;
  const m = /^\s*#\s+(.+?)\s*$/m.exec(md);
  const t = m?.[1]?.replace(/[#*`_]/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
  if (!t || t.length > 40) return undefined;
  return t;
}

/** 从 README 的「术语 / 名词 / 概念」章节提取术语表（支持表格与列表写法） */
export function extractGlossary(md: string): Array<{ term: string; meaning: string }> {
  if (!md) return [];
  const lines = md.split(/\r?\n/);
  const out: Array<{ term: string; meaning: string }> = [];
  const seen = new Set<string>();
  let inSection = false;
  let sectionLevel = 0;
  const push = (term: string, meaning: string) => {
    const t = term.replace(/[*`]/g, '').trim();
    const m = meaning.replace(/[*`]/g, '').trim();
    if (!t || !m || t.length > 30 || seen.has(t)) return;
    seen.add(t);
    out.push({ term: t, meaning: m });
  };
  for (const line of lines) {
    const hm = /^(#{1,4})\s+(.*)$/.exec(line);
    if (hm) {
      const level = hm[1].length;
      if (inSection && level <= sectionLevel) inSection = false;
      if (/术语|名词|概念|glossary|词汇/i.test(hm[2])) {
        inSection = true;
        sectionLevel = level;
      }
      continue;
    }
    if (!inSection) continue;
    const l = line.trim();
    if (!l) continue;
    if (l.startsWith('|')) {
      const cells = l.split('|').map((c) => c.trim()).filter(Boolean);
      if (cells.length >= 2 && !/^[-:]+$/.test(cells[0]) && !/术语|名词|term/i.test(cells[0])) {
        push(cells[0], cells.slice(1).join(' '));
      }
      continue;
    }
    const lm = /^[-*+]\s+(?:\*\*)?([^：:*]+)(?:\*\*)?\s*[：:]\s*(.+)$/.exec(l);
    if (lm) push(lm[1], lm[2]);
  }
  return out.slice(0, 12);
}

// ---------- 前端解析：页面路由 + API 调用 ----------

interface RawApiCall {
  method: HttpMethod;
  path: string;
  sourceFile: string;
  name?: string;
}

const FRONTEND_EXT = /\.(tsx|jsx|vue|ts|js)$/i;
const FRONTEND_EXCLUDE = /(\.d\.ts$|\.config\.(ts|js|mjs|cjs)$|\.test\.|\.spec\.|vite\.config|tailwind\.config|postcss\.config|eslint|prettier|__tests__|\/dist\/|\/build\/|\/coverage\/|src[\\/]main[\\/]java|src[\\/]test[\\/]java)/i;

function isFrontendSource(rel: string): boolean {
  if (!FRONTEND_EXT.test(rel)) return false;
  if (FRONTEND_EXCLUDE.test(rel)) return false;
  return true;
}

function normalizeFrontPath(raw: string): string | null {
  let s = raw.trim();
  if (!s) return null;
  if (/^(https?:)?\/\//i.test(s)) {
    if (!/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(s)) return null;
    s = s.replace(/^https?:\/\/[^/]+/i, '');
  }
  if (!s.startsWith('/')) {
    if (/^(api|v\d)\//i.test(s)) s = `/${s}`;
    else return null;
  }
  s = s.split('?')[0].split('#')[0];
  s = s.replace(/\$\{[^}]+\}/g, ':p');
  s = s.replace(/\/+/g, '/');
  if (s.length > 1) s = s.replace(/\/+$/, '');
  if (s.length < 2) return null;
  if (/\.(png|jpe?g|gif|svg|css|js|woff2?|ico|html?)$/i.test(s)) return null;
  return s;
}

/** 从单个前端源码文件提取 API 调用 */
export function extractFrontendApiCalls(src: string, sourceFile: string): RawApiCall[] {
  src = stripJsComments(src);
  const out: RawApiCall[] = [];
  const seen = new Set<string>();
  const add = (method: string, rawPath: string, name?: string) => {
    const m = method.toUpperCase() as HttpMethod;
    if (!['GET', 'POST', 'PUT', 'DELETE', 'PATCH'].includes(m)) return;
    const p = normalizeFrontPath(rawPath);
    if (!p) return;
    const key = `${m} ${p}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ method: m, path: p, sourceFile, name });
  };

  // 1) 实例方法调用：axios.get('/api/x') / http.post<T>(prefix + `/api/x`, data) / request.put(...)
  //    用括号配对扫描代替正则，支持嵌套泛型、多行参数、常量拼接与模板字符串
  const callRe = /\b(?:axios|request|http|api|service|client)\s*\.\s*(get|post|put|delete|patch)\b/g;
  let cm: RegExpExecArray | null;
  while ((cm = callRe.exec(src))) {
    let i = cm.index + cm[0].length;
    while (i < src.length && /\s/.test(src[i])) i++;
    // 跳过可选泛型参数 <T>（支持 Omit<A, B>[] 这类嵌套）
    if (src[i] === '<') {
      let depth = 0;
      for (; i < src.length; i++) {
        if (src[i] === '<') depth++;
        else if (src[i] === '>') {
          depth--;
          if (depth === 0) {
            i++;
            break;
          }
        }
      }
      while (i < src.length && /\s/.test(src[i])) i++;
    }
    if (src[i] !== '(') continue;
    const [argsText, end] = readBalanced(src, i);
    callRe.lastIndex = Math.max(callRe.lastIndex, end + 1);
    const args = splitTopArgs(argsText);
    if (args.length === 0) continue;
    const lit = firstLiteralInExpr(args[0]);
    if (lit != null) add(cm[1], lit);
  }
  // 2) axios({ url: '/api/x', method: 'post' }) / request({ ... })
  for (const m of src.matchAll(/\b(?:axios|request|http|api|service)\s*\(\s*\{([\s\S]{0,400}?)\}\s*\)/gi)) {
    const block = m[1];
    const url = /url\s*:\s*([`'"])([^`'"]+)\1/.exec(block);
    if (!url) continue;
    const method = /method\s*:\s*['"`]([a-z]+)['"`]/i.exec(block)?.[1] ?? 'get';
    add(method, url[2]);
  }
  // 3) fetch('/api/x', { method: 'POST' })
  for (const m of src.matchAll(/\bfetch\s*\(\s*([`'"])([^`'"]+)\1\s*(?:,\s*\{([\s\S]{0,300}?)\})?/gi)) {
    const method = m[3] ? /method\s*:\s*['"`]([a-z]+)['"`]/i.exec(m[3])?.[1] ?? 'get' : 'get';
    add(method, m[2]);
  }
  // 4) { url: '/api/x', method: 'post' } 或顺序相反
  for (const m of src.matchAll(/url\s*:\s*([`'"])([^`'"]+)\1[\s\S]{0,100}?method\s*:\s*['"`]([a-z]+)['"`]/gi)) {
    add(m[3], m[2]);
  }
  for (const m of src.matchAll(/method\s*:\s*['"`]([a-z]+)['"`][\s\S]{0,100}?url\s*:\s*([`'"])([^`'"]+)\2/gi)) {
    add(m[1], m[3]);
  }
  return out;
}

/** 路由条目：路径 + 可选名称/标题 + 组件文件（用于把页面和它的 API 调用准确关联起来） */
export interface RouteEntry {
  path: string;
  name?: string;
  title?: string;
  componentImport?: string;
  /** 隐藏/弃用路由（meta.hidden、visible:false、注释路由等），不计入真实业务页面 */
  hidden?: boolean;
}

/** 判断一段路由配置文本是否标记为隐藏/弃用（常见后台框架约定） */
function isHiddenRouteCfg(cfg: string): boolean {
  return /\bhidden\s*:\s*true\b|\bvisible\s*:\s*false\b|\bhideInMenu\s*:\s*true\b|\bignoreRoute\s*:\s*true\b|\baffix\s*:\s*false[\s\S]{0,40}\bhidden\s*:\s*true\b/i.test(cfg);
}

function normalizeRoutePath(raw: string): string | null {
  let r = raw.trim();
  if (!r || r === '*' || r === '/*' || /^https?:/i.test(r) || r.startsWith('#')) return null;
  if (!r.startsWith('/')) r = `/${r}`;
  r = r.replace(/\/+/g, '/');
  if (r.length > 1) r = r.replace(/\/+$/, '');
  return r;
}

/**
 * 提取路由条目（路径 + 组件文件映射）：
 * 1) 路由辅助函数 route("/path", "Name", () => import("@/views/x.vue"), "标题", meta)；
 * 2) 对象配置 { path: "/x" | CONST, component: () => import("@/views/x.vue") }；
 * 3) React Router <Route path="/x"> / Next.js 约定式路由（无组件映射，由调用方按文件归属）。
 */
export function extractFrontendRouteEntries(
  src: string,
  rel: string,
  constMap: Map<string, string> = new Map(),
): RouteEntry[] {
  src = stripJsComments(src);
  const entries: RouteEntry[] = [];
  const seen = new Set<string>();

  const resolvePathExpr = (expr: string): string | null => {
    const e = expr.trim();
    const lit = firstLiteralInExpr(e);
    if (lit != null) return lit;
    const ident = /^([A-Za-z_$][\w$]*)$/.exec(e)?.[1];
    if (ident && constMap.has(ident)) return constMap.get(ident)!;
    return null;
  };
  const addEntry = (rawPath: string | null, opts: Omit<RouteEntry, 'path'> = {}) => {
    if (!rawPath) return;
    // 隐藏/弃用路由不属于"前端真实显示的业务"，直接忽略
    if (opts.hidden) return;
    const p = normalizeRoutePath(rawPath);
    if (!p) return;
    const key = `${p}::${opts.componentImport ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    entries.push({ path: p, ...opts });
  };

  // a) 路由辅助函数 route("/path", "Name", () => import("@/views/x.vue"), "标题", meta)
  const routeRe = /(^|[^.\w$])route\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = routeRe.exec(src))) {
    const openIdx = m.index + m[0].length - 1;
    const [argsText, end] = readBalanced(src, openIdx);
    routeRe.lastIndex = Math.max(routeRe.lastIndex, end + 1);
    const args = splitTopArgs(argsText);
    if (args.length < 2) continue;
    const rawPath = resolvePathExpr(args[0]);
    if (!rawPath) continue;
    const name = args[1] ? firstLiteralInExpr(args[1]) ?? undefined : undefined;
    const componentImport = /import\s*\(\s*["'`]([^"'`]+)["'`]\s*\)/.exec(args[2] ?? '')?.[1];
    const title = args[3] ? firstLiteralInExpr(args[3]) ?? undefined : undefined;
    const hidden = args.slice(4).some(isHiddenRouteCfg);
    addEntry(rawPath, { name, title, componentImport, hidden });
  }

  // b) 对象配置：path: "/x" 或 path: CONST，配合 component: () => import("@/views/x.vue")
  const objRe = /\bpath\s*:\s*([^,\n}]+)[\s\S]{0,260}?\bcomponent\s*:\s*(?:\(\)\s*=>\s*)?import\s*\(\s*["'`]([^"'`]+)["'`]\s*\)/g;
  while ((m = objRe.exec(src))) {
    const seg = m[0];
    // 跨越了对象边界（在 component 之前遇到 }）说明不是同一个路由对象，跳过
    const brace = seg.indexOf('}');
    if (brace >= 0) {
      objRe.lastIndex = m.index + brace;
      continue;
    }
    const rawPath = resolvePathExpr(m[1]);
    if (!rawPath) continue;
    const name = /\bname\s*:\s*["'`]([^"'`]+)["'`]/.exec(seg.slice(0, seg.indexOf('component')))?.[1];
    // 标题取同一对象内 component 之后的第一个 title（遇到下一个 path: 即停止）
    let title: string | undefined;
    const tail = src.slice(m.index + seg.length, m.index + seg.length + 420);
    const nextPath = tail.search(/\bpath\s*:/);
    const titleSeg = nextPath >= 0 ? tail.slice(0, nextPath) : tail;
    const tm = /\btitle\s*:\s*["'`]([^"'`]+)["'`]/.exec(titleSeg);
    if (tm) title = tm[1];
    const hidden = isHiddenRouteCfg(seg) || isHiddenRouteCfg(titleSeg);
    addEntry(rawPath, { name, title, componentImport: m[2], hidden });
  }

  // c) React Router <Route path="/x">（组件在元素内，无法静态映射，仅记录路径）
  for (const r of src.matchAll(/<Route\b[^>]*\bpath\s*=\s*["'`]([^"'`]+)["'`]/g)) addEntry(r[1]);

  // d) Next.js / Nuxt 约定式路由（只在项目根或 src 下的 pages / app 目录生效，避免误判 Vite 的 frontend/src/pages）
  const nextPages = /^(?:src\/)?pages\/(.+)\.(tsx|jsx|ts|js)$/i.exec(rel);
  if (nextPages && !nextPages[1].startsWith('_') && !nextPages[1].startsWith('api/')) {
    addEntry(`/${nextPages[1].replace(/\/index$/, '')}`);
  }
  const nextApp = /^(?:src\/)?app\/(.+)\/page\.(tsx|jsx|ts|js)$/i.exec(rel);
  if (nextApp) addEntry(`/${nextApp[1]}`);

  return entries;
}

/** 从单个前端源码文件提取路由路径 */
export function extractFrontendRoutes(
  src: string,
  rel: string,
  constMap: Map<string, string> = new Map(),
): string[] {
  src = stripJsComments(src);
  const routes = new Set<string>();
  const add = (raw: string) => {
    const r = normalizeRoutePath(raw);
    if (r) routes.add(r);
  };

  // 路由条目（route() 辅助函数 / 对象配置 / <Route> / 约定式路由）
  for (const e of extractFrontendRouteEntries(src, rel, constMap)) add(e.path);

  // 路由文件里剩余的 path: 写法（含常量 path: LOGIN_URL、嵌套 children 相对路径）
  const isRouteFile =
    /(router|routes|route|menu|nav|sidebar)/i.test(rel) ||
    /createBrowserRouter|createRoutesFromElements|<Routes\b|RouterView|createRouter|routes\s*[:=]\s*\[/.test(src);
  if (isRouteFile) {
    for (const m of src.matchAll(/\bpath\s*:\s*([^,\n}]+)/g)) {
      // 同一路由对象内的隐藏标记：跳过隐藏/弃用页面，只保留真实显示的业务
      const around = src.slice(Math.max(0, m.index - 60), m.index + 240);
      if (isHiddenRouteCfg(around)) continue;
      const expr = m[1].trim();
      const lit = firstLiteralInExpr(expr);
      if (lit) {
        add(lit);
        continue;
      }
      const ident = /^([A-Za-z_$][\w$]*)/.exec(expr)?.[1];
      if (ident && constMap.has(ident)) add(constMap.get(ident)!);
    }
  }

  return [...routes];
}

function resolveImportPath(spec: string, fromRel: string, allPaths: Set<string>): string | null {
  let raw = '';
  if (spec.startsWith('@/')) raw = `src/${spec.slice(2)}`;
  else if (spec.startsWith('.')) raw = `${dirName(fromRel)}/${spec}`;
  else return null;
  // 折叠 ./ 与 ../ 段，得到真实的相对路径
  const parts: string[] = [];
  for (const seg of normalizeSlashes(raw).split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      parts.pop();
      continue;
    }
    parts.push(seg);
  }
  const base = parts.join('/');
  const exts = ['', '.ts', '.tsx', '.js', '.jsx', '.vue', '/index.ts', '/index.tsx', '/index.js', '/index.vue', '/index.jsx'];
  for (const e of exts) {
    const cand = base + e;
    if (allPaths.has(cand)) return cand;
    for (const p of allPaths) {
      if (p === cand || p.endsWith(`/${cand}`)) return p;
    }
  }
  return null;
}

interface FrontendFileInfo {
  rel: string;
  src: string;
  calls: RawApiCall[];
  routes: string[];
  routeEntries: RouteEntry[];
}

/** 组装前端页面档案：路由条目（含组件文件）→ 页面自身 + 通过 import 引入的 API 封装文件里的调用 */
function buildFrontendPages(files: FrontendFileInfo[]): FrontendPageArchive[] {
  const allPaths = new Set(files.map((f) => f.rel));
  const byRel = new Map(files.map((f) => [f.rel, f]));
  const collectCalls = (file: FrontendFileInfo, depth: number, acc: RawApiCall[], visited: Set<string>) => {
    if (visited.has(file.rel)) return;
    visited.add(file.rel);
    acc.push(...file.calls);
    if (depth <= 0) return;
    for (const m of file.src.matchAll(/(?:import\s+[\s\S]{0,400}?from\s+|import\s*\(\s*|require\s*\(\s*)['"]([^'"]+)['"]/g)) {
      const resolved = resolveImportPath(m[1], file.rel, allPaths);
      if (!resolved) continue;
      const target = byRel.get(resolved);
      if (target) collectCalls(target, depth - 1, acc, visited);
    }
  };

  const pages: FrontendPageArchive[] = [];
  const seenPage = new Set<string>();
  const addPage = (route: string, name: string, sourceFile: string, calls: RawApiCall[]) => {
    const key = `${route}::${sourceFile}`;
    if (seenPage.has(key)) return;
    seenPage.add(key);
    const uniq = new Map<string, FrontendApiCall>();
    calls.forEach((c) => {
      const k = `${c.method} ${c.path}`;
      if (!uniq.has(k)) uniq.set(k, { method: c.method, path: c.path, sourceFile: c.sourceFile, name: c.name });
    });
    pages.push({ path: route, name, sourceFile, apis: [...uniq.values()] });
  };

  // 1) 带组件映射的路由条目：页面源码 = 组件文件，API 调用从组件文件沿 import 收集
  for (const f of files) {
    for (const e of f.routeEntries) {
      if (!e.componentImport) continue;
      const compRel = resolveImportPath(e.componentImport, f.rel, allPaths);
      const compFile = compRel ? byRel.get(compRel) : undefined;
      if (!compFile) continue;
      const calls: RawApiCall[] = [];
      collectCalls(compFile, 3, calls, new Set());
      addPage(e.path, e.title || e.name || pageNameFromRoute(e.path), compFile.rel, calls);
    }
  }

  // 2) 其余路由（无组件映射）：归属到声明它的文件
  for (const f of files) {
    const mapped = new Set(f.routeEntries.filter((e) => e.componentImport).map((e) => e.path));
    for (const route of f.routes) {
      if (mapped.has(route)) continue;
      const calls: RawApiCall[] = [];
      collectCalls(f, 3, calls, new Set());
      const entry = f.routeEntries.find((e) => e.path === route);
      addPage(route, entry?.title || entry?.name || pageNameFromRoute(route), f.rel, calls);
    }
  }

  // 没有任何路由定义时：用带 API 调用的文件合成页面
  if (pages.length === 0) {
    for (const f of files) {
      if (f.calls.length === 0) continue;
      const uniq = new Map<string, FrontendApiCall>();
      f.calls.forEach((c) => {
        const k = `${c.method} ${c.path}`;
        if (!uniq.has(k)) uniq.set(k, { method: c.method, path: c.path, sourceFile: c.sourceFile });
      });
      pages.push({
        path: `/${baseName(f.rel).replace(/\.[^.]+$/, '')}`,
        name: baseName(f.rel).replace(/\.[^.]+$/, ''),
        sourceFile: f.rel,
        apis: [...uniq.values()],
      });
      if (pages.length >= 12) break;
    }
  }
  return pages.slice(0, 60);
}

function pageNameFromRoute(route: string): string {
  if (route === '/' || route === '') return '首页';
  const seg = route.split('/').filter(Boolean).pop() ?? route;
  return seg.replace(/[:*]/g, '').replace(/[-_]/g, ' ');
}

/** 匹配前端调用与后端接口（路径归一化 + 去 /api 前缀 + 后缀匹配） */
function matchInterface(call: { method: HttpMethod; path: string }, interfaces: InterfaceArchive[]): InterfaceArchive | undefined {
  const strip = (p: string) => p.replace(/^\/api(\/v\d+)?/, '');
  const cp = normalizePath(call.path);
  for (const a of interfaces) {
    if (a.method !== call.method) continue;
    const ap = normalizePath(a.path);
    if (ap === cp || strip(ap) === strip(cp) || ap === strip(cp) || strip(ap) === cp) return a;
  }
  for (const a of interfaces) {
    if (a.method !== call.method) continue;
    const ap = normalizePath(a.path);
    if (cp.length > 4 && ap.length > 4 && (ap.endsWith(cp) || cp.endsWith(ap))) return a;
  }
  return undefined;
}

function normalizePath(p: string): string {
  let s = (p ?? '').trim().toLowerCase();
  s = s.replace(/\$\{[^}]+\}|\{[^}]+\}/g, ':p');
  s = s.replace(/\/+/g, '/');
  if (s.length > 1) s = s.replace(/\/+$/, '');
  return s;
}

// ---------- 自动补全档案（无大模型也能把页面填满） ----------

function extractPomInfo(xml: string): { artifactId?: string; deps: string[]; dbs: string[]; springBoot: boolean } {
  const deps: string[] = [];
  const dbs = new Set<string>();
  for (const m of xml.matchAll(/<dependency>([\s\S]*?)<\/dependency>/g)) {
    const art = /<artifactId>([^<]+)<\/artifactId>/.exec(m[1])?.[1]?.trim();
    if (!art) continue;
    const ver = /<version>([^<]+)<\/version>/.exec(m[1])?.[1]?.trim();
    deps.push(`${art}${ver ? ` ${ver}` : ''}`);
    const low = art.toLowerCase();
    if (/postgresql/.test(low)) dbs.add('PostgreSQL');
    if (/mysql/.test(low)) dbs.add('MySQL');
    if (/redis/.test(low)) dbs.add('Redis');
    if (/elasticsearch/.test(low)) dbs.add('Elasticsearch');
    if (/mongodb/.test(low)) dbs.add('MongoDB');
    if (deps.length >= 24) break;
  }
  // 项目自身 artifactId 在 <dependencies> / <dependencyManagement> 之前（跳过 <parent> 里的父工程 artifactId）
  const head = xml.split(/<dependencies>|<dependencyManagement>/)[0] ?? xml;
  const artifactId = /<artifactId>([^<]+)<\/artifactId>/.exec(head.replace(/<parent>[\s\S]*?<\/parent>/, ''))?.[1]?.trim();
  return { artifactId, deps, dbs: [...dbs], springBoot: /spring-boot/i.test(xml) };
}

interface PackageJsonInfo {
  name?: string;
  description?: string;
  author?: string;
  deps: string[];
  depNames: Record<string, string>;
  scripts: Record<string, string>;
  hints: string[];
}

function parsePackageJson(text: string): PackageJsonInfo | null {
  try {
    const j = JSON.parse(text) as {
      name?: string; description?: string; author?: string | { name?: string };
      dependencies?: Record<string, string>; devDependencies?: Record<string, string>;
      scripts?: Record<string, string>;
    };
    const depNames = { ...(j.dependencies ?? {}), ...(j.devDependencies ?? {}) };
    const deps = Object.entries(depNames).map(([k, v]) => `${k} ${String(v).replace(/^[\^~]/, '')}`);
    const hints: string[] = [];
    if (depNames.react) hints.push('React');
    if (depNames.vue) hints.push('Vue');
    if (depNames.vite) hints.push('Vite');
    if (depNames.next) hints.push('Next.js');
    if (depNames.express || depNames.koa || depNames.fastify) hints.push('Node.js');
    if (depNames.typescript) hints.push('TypeScript');
    if (depNames.tailwindcss) hints.push('Tailwind CSS');
    if (depNames.axios) hints.push('Axios');
    if (depNames['react-router-dom'] || depNames['react-router']) hints.push('React Router');
    return {
      name: j.name,
      description: j.description,
      author: typeof j.author === 'string' ? j.author : j.author?.name,
      deps,
      depNames,
      scripts: j.scripts ?? {},
      hints,
    };
  } catch {
    return null;
  }
}

function extractPorts(yml: string, viteConf: string, pkg: PackageJsonInfo | null): { backendPort?: number; frontendPort?: number } {
  let backendPort: number | undefined;
  let frontendPort: number | undefined;
  if (yml) {
    const m1 = /server:\s*\n\s*port:\s*(\d+)/.exec(yml) ?? /server\.port\s*=\s*(\d+)/.exec(yml);
    if (m1) backendPort = Number(m1[1]);
  }
  if (viteConf) {
    const m2 = /port\s*:\s*(\d+)/.exec(viteConf);
    if (m2) frontendPort = Number(m2[1]);
  }
  if (!frontendPort && pkg?.scripts?.dev) {
    const m3 = /--port\s+(\d+)/.exec(pkg.scripts.dev);
    if (m3) frontendPort = Number(m3[1]);
  }
  if (!frontendPort && pkg?.depNames?.vite) frontendPort = 5173;
  if (!backendPort && pkg?.scripts?.start) {
    const m4 = /--port\s+(\d+)/.exec(pkg.scripts.start);
    if (m4) backendPort = Number(m4[1]);
  }
  return { backendPort, frontendPort };
}

function deriveSetupSteps(opts: {
  readme: string;
  hasBackend: boolean;
  hasFrontend: boolean;
  pkg: PackageJsonInfo | null;
  frontendDir?: string;
  backendPort?: number;
  frontendPort?: number;
}): string[] {
  const fromReadme = extractSetupSteps(opts.readme);
  if (fromReadme.length > 0) return fromReadme;
  const steps: string[] = [];
  const { pkg, hasBackend, hasFrontend } = opts;
  if (hasBackend) {
    steps.push(`后端启动：在项目根目录执行 mvn spring-boot:run（或 mvn -DskipTests package 后 java -jar target/*.jar），默认端口 ${opts.backendPort ?? 8080}`);
  }
  if (hasFrontend) {
    const dir = opts.frontendDir ? `进入 ${opts.frontendDir} 目录，` : '';
    if (pkg) steps.push(`前端依赖：${dir}执行 npm install`);
    if (pkg?.scripts?.dev) steps.push(`前端启动：${dir}执行 npm run dev${opts.frontendPort ? `（默认端口 ${opts.frontendPort}）` : ''}`);
    else if (pkg?.scripts?.start) steps.push(`前端启动：${dir}执行 npm start${opts.frontendPort ? `（默认端口 ${opts.frontendPort}）` : ''}`);
    if (pkg?.scripts?.build) steps.push(`前端构建：${dir}执行 npm run build`);
  }
  if (steps.length === 0) {
    steps.push('未从 README 解析到启动步骤：请根据项目构建文件（pom.xml / package.json / Dockerfile）安装依赖并启动服务');
  }
  return steps.slice(0, 6);
}

function deriveAccessEntry(opts: {
  readme: string;
  hasBackend: boolean;
  hasFrontend: boolean;
  backendPort?: number;
  frontendPort?: number;
}): string | undefined {
  const m = /https?:\/\/(?:localhost|127\.0\.0\.1):\d+[^\s)）`"']*/.exec(opts.readme);
  if (m) return m[0];
  if (opts.hasFrontend && opts.frontendPort) return `http://localhost:${opts.frontendPort}`;
  if (opts.hasBackend) return `http://localhost:${opts.backendPort ?? 8080}`;
  return undefined;
}

function deriveAdrs(opts: {
  techStack: string[];
  hasFrontend: boolean;
  hasBackend: boolean;
  dbs: string[];
  apiCallCount: number;
  controllerCount: number;
}): AdrItem[] {
  const adrs: AdrItem[] = [];
  if (opts.techStack.length > 0) {
    adrs.push({
      code: 'ADR-001',
      title: '技术栈选型',
      decision: `采用 ${opts.techStack.join(' + ')}`,
      reason: `由源码目录与依赖文件（pom.xml / package.json）自动识别，选型原因待人工补充确认`,
    });
  }
  if (opts.hasFrontend && opts.hasBackend) {
    adrs.push({
      code: 'ADR-002',
      title: '前后端分离架构',
      decision: '前端页面通过 HTTP 调用后端 REST 接口，前后端独立构建部署',
      reason: `源码同时包含前端工程与后端 Controller（解析出 ${opts.controllerCount} 个控制器、${opts.apiCallCount} 处前端 API 调用）`,
    });
  }
  if (opts.dbs.length > 0) {
    adrs.push({
      code: 'ADR-003',
      title: '数据存储与中间件',
      decision: `使用 ${opts.dbs.join('、')}`,
      reason: '由后端依赖清单（pom.xml / application 配置）自动识别，具体用途待人工确认',
    });
  }
  return adrs;
}

function deriveArchitecture(opts: {
  techStack: string[];
  hasFrontend: boolean;
  hasBackend: boolean;
  dbs: string[];
  frontendPages: number;
  apiCalls: number;
  controllers: number;
  interfaces: number;
}): string {
  const parts: string[] = [];
  if (opts.hasFrontend) parts.push(`前端工程（${opts.frontendPages} 个页面路由、${opts.apiCalls} 处 API 调用）`);
  if (opts.hasBackend) parts.push(`后端服务（${opts.controllers} 个 Controller、${opts.interfaces} 个接口）`);
  if (opts.dbs.length > 0) parts.push(`数据与中间件（${opts.dbs.join('、')}）`);
  if (parts.length === 0) return `技术栈：${opts.techStack.join(' / ') || '未识别'}`;
  return `由导入解析自动生成：${parts.join(' → ')}。`;
}

function deriveChains(opts: {
  hasFrontend: boolean;
  hasBackend: boolean;
  dbs: string[];
  frontendPages: number;
  apiCalls: number;
  controllers: number;
  /** 真实可见页面（已排除隐藏/弃用路由）：用于生成贴合真实业务的链路环节 */
  realPages?: Array<{ name: string; path: string; apiPaths: string[] }>;
  /** 真实接口：用于把页面调用落到具体后端接口 */
  realInterfaces?: Array<{ name: string; path: string; method: string }>;
}): ArchitectureChain[] {
  if (!opts.hasFrontend && !opts.hasBackend) return [];
  const steps: string[] = [];

  // 有真实页面时：以"真实页面 → 它调用的 API → 后端接口"组织链路，而不是笼统的统计数字
  const pages = opts.realPages ?? [];
  const ifaces = opts.realInterfaces ?? [];
  if (pages.length > 0) {
    // 选取 API 调用最多、最像主业务的 3 个页面作为链路主干
    const mainPages = [...pages]
      .filter((p) => p.apiPaths.length > 0)
      .sort((a, b) => b.apiPaths.length - a.apiPaths.length)
      .slice(0, 3);
    mainPages.forEach((p) => {
      const apiSample = p.apiPaths.slice(0, 3).join('、');
      const matched = p.apiPaths
        .map((ap) => ifaces.find((i) => ap.includes(i.path) || i.path.includes(ap)))
        .filter((x): x is NonNullable<typeof x> => !!x)
        .slice(0, 2)
        .map((i) => `${i.method} ${i.path}`)
        .join('、');
      steps.push(`${p.name}（${p.path}）→ 调用 ${apiSample}${matched ? ` → 后端 ${matched}` : ''}`);
    });
    if (steps.length === 0) steps.push(...pages.slice(0, 3).map((p) => `${p.name}（${p.path}）`));
  } else {
    if (opts.hasFrontend) steps.push(`前端页面（${opts.frontendPages} 个可见路由页面）`);
    if (opts.hasFrontend && opts.hasBackend) steps.push(`HTTP API 调用（${opts.apiCalls} 处）→ 后端 Controller（${opts.controllers} 个）`);
  }

  if (opts.hasBackend) steps.push('后端 Service / Mapper 处理业务逻辑');
  if (opts.dbs.length > 0) steps.push(`数据与中间件：${opts.dbs.join('、')}`);

  return [
    {
      id: 'chain-auto-1',
      name: opts.hasFrontend && opts.hasBackend ? '前后端调用链路' : opts.hasBackend ? '后端请求处理链路' : '前端页面调用链路',
      desc: pages.length > 0
        ? '从页面操作到后端接口再到数据存储的完整调用路径。'
        : '从请求入口到数据存储的完整调用路径。',
      steps,
    },
  ];
}

// ---------- 源码线索扫描（国密 / 加密 / 鉴权 / 数据与中间件 / 外部集成） ----------

interface EvidenceRule {
  topic: string;
  terms: string[];
  re: RegExp;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const EVIDENCE_TERMS: Array<{ topic: string; terms: string[] }> = [
  {
    topic: '国密',
    terms: ['国密', '商用密码', 'SM2', 'SM3', 'SM4', 'SM9', 'sm-crypto', 'smCrypto', 'sm2', 'sm3', 'sm4', 'bouncycastle', 'bcprov', 'gmssl', 'GmSSL', '密码机', '加密机', '密评', '等保', '国密算法'],
  },
  {
    topic: '加密与签名',
    terms: ['加密', '解密', '加解密', '签名', '验签', 'AES', 'RSA', '3DES', 'SHA-256', 'SHA256', 'MD5', 'Cipher', 'encrypt', 'decrypt', 'SecretKey', 'KeyPair', 'X509', 'Certificate'],
  },
  {
    topic: '鉴权与安全',
    terms: ['JWT', 'OAuth', 'SSO', '鉴权', '权限校验', 'Spring Security', 'Shiro', 'SecurityFilterChain', 'HandlerInterceptor', '@PreAuthorize', '@RequiresPermissions', '@RequirePermission', 'Authorization', 'AccessToken', '单点登录', '认证'],
  },
  {
    topic: '数据与中间件',
    terms: ['Redis', 'MySQL', 'PostgreSQL', 'Oracle', '达梦', 'DM8', '人大金仓', 'Kingbase', 'Elasticsearch', 'RabbitMQ', 'Kafka', 'MinIO', 'OSS', 'MongoDB', 'Druid', 'Hikari', '数据源', 'JdbcTemplate'],
  },
  {
    topic: '外部集成',
    terms: ['RestTemplate', 'WebClient', 'Feign', 'HttpClient', 'OkHttp', 'WebService', 'CXF', '政务云', '气象', '深水', '密钥', '证书', 'SSLContext', '第三方接口'],
  },
];

const CODE_EVIDENCE_RULES: EvidenceRule[] = EVIDENCE_TERMS.map((r) => ({
  topic: r.topic,
  terms: r.terms,
  re: new RegExp(r.terms.map(escapeRegExp).join('|'), 'i'),
}));

const CODE_SCAN_EXT = /\.(java|kt|ts|tsx|js|jsx|vue|xml|yml|yaml|properties|conf|sql|json)$/i;

/** 扫描源码关键词命中：返回带文件/行号/片段的证据（按主题限量，避免噪音与体积过大） */
async function scanCodeEvidence(
  paths: string[],
  readSrc: (rel: string) => Promise<string>,
  limit: number,
): Promise<CodeEvidence[]> {
  const priority = (p: string): number => {
    if (/security|crypto|encrypt|decrypt|sm2|sm3|sm4|国密|gmssl|auth|jwt|sso|filter|interceptor|pom\.xml|package\.json|application|bootstrap|nginx|\.sql$/i.test(p)) return 0;
    if (/config|util|service|entity|mapper|dto|common/i.test(p)) return 1;
    if (/\.(java|vue|ts)$/i.test(p)) return 2;
    return 3;
  };
  const candidates = paths
    .filter((p) => CODE_SCAN_EXT.test(p))
    .map((p, i) => ({ p, i, score: priority(p) }))
    .sort((a, b) => a.score - b.score || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.p);

  const evidence: CodeEvidence[] = [];
  const seen = new Set<string>();
  const topicCount = new Map<string, number>();
  const MAX_PER_TOPIC = 40;
  const MAX_PER_FILE = 6;

  for (const rel of candidates) {
    const src = await readSrc(rel);
    if (!src) continue;
    const lines = src.split(/\r?\n/);
    let fileHits = 0;
    for (let li = 0; li < lines.length && fileHits < MAX_PER_FILE; li++) {
      const raw = lines[li];
      if (!raw || raw.length > 600) continue;
      const line = raw.trim();
      if (!line) continue;
      for (const rule of CODE_EVIDENCE_RULES) {
        if ((topicCount.get(rule.topic) ?? 0) >= MAX_PER_TOPIC) continue;
        const m = rule.re.exec(line);
        if (!m) continue;
        const term = m[0];
        const k = `${rel}:${li}:${rule.topic}`;
        if (seen.has(k)) continue;
        seen.add(k);
        evidence.push({
          topic: rule.topic,
          term,
          file: rel,
          line: li + 1,
          snippet: line.slice(0, 220),
          context: lines.slice(Math.max(0, li - 3), Math.min(lines.length, li + 4))
            .map((txt, k) => `L${Math.max(1, li - 2) + k} ${txt.trim().slice(0, 160)}`)
            .join('\n'),
        });
        topicCount.set(rule.topic, (topicCount.get(rule.topic) ?? 0) + 1);
        fileHits++;
        break;
      }
    }
    if (evidence.length >= 180) break;
  }
  return evidence;
}

/** 从 Entity（@TableName / 类名）与 SQL（CREATE TABLE）识别数据表 */
function camelToSnake(s: string): string {
  return s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/^_+/, '').toLowerCase();
}

async function scanDataTables(paths: string[], readSrc: (rel: string) => Promise<string>): Promise<DataTableArchive[]> {
  const entityPaths = paths.filter((p) => /(Entity|DO|PO)\.java$/i.test(p)).slice(0, 80);
  const sqlPaths = paths.filter((p) => /\.sql$/i.test(p)).slice(0, 20);
  const names = new Map<string, string>();
  for (const p of entityPaths) {
    const src = await readSrc(p);
    if (!src) continue;
    const tn = /@TableName\s*\(\s*(?:value\s*=\s*)?["']([^"']+)["']/.exec(src)?.[1];
    const cls = /(?:class|record)\s+(\w+)/.exec(src)?.[1] ?? baseName(p).replace(/\.java$/, '');
    const name = tn || camelToSnake(cls.replace(/(Entity|DO|PO)$/, ''));
    if (name && name.length >= 2) names.set(name, `由源码实体 ${baseName(p)} 识别`);
  }
  for (const p of sqlPaths) {
    const src = await readSrc(p);
    for (const m of src.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"']?([A-Za-z0-9_]+)[`"']?/gi)) {
      const t = m[1];
      if (t && !names.has(t)) names.set(t, `由 SQL 脚本 ${baseName(p)} 识别`);
    }
  }
  return Array.from(names.entries()).slice(0, 60).map(([name, desc]) => ({
    name,
    desc,
    module: '',
    owner: '',
    source: desc.startsWith('由 SQL') ? ('sql' as const) : ('entity' as const),
  }));
}

/** 由接口所属模块（Controller）归纳模块地图；没有后端模块时回退到目录/前端路由分组 */
function deriveModulesFromData(
  interfaces: InterfaceArchive[],
  frontendPages: FrontendPageArchive[],
  fallback: ModuleItem[],
): ModuleItem[] {
  const byMod = new Map<string, InterfaceArchive[]>();
  interfaces.forEach((a) => {
    if (!a.module || a.module.includes('前端 API 调用')) return;
    const arr = byMod.get(a.module) ?? [];
    arr.push(a);
    byMod.set(a.module, arr);
  });
  if (byMod.size > 0) {
    return Array.from(byMod.entries())
      .sort((a, b) => b[1].length - a[1].length)
      .slice(0, 14)
      .map(([name, apis]) => ({
        name: name.replace(/\s*模块$/, ''),
        // 不写死接口数：接口档案会随重新同步/AI补全变化，数量由页面按实时数据渲染
        desc: `如：${apis.slice(0, 3).map((a) => a.name).join('、')}`,
        owner: '',
      }));
  }
  const routeGroups = new Map<string, number>();
  frontendPages.forEach((p) => {
    const g = routeGroupOf(p.path);
    routeGroups.set(g, (routeGroups.get(g) ?? 0) + 1);
  });
  if (routeGroups.size > 0) {
    return Array.from(routeGroups.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([g, n]) => ({ name: g, desc: `前端路由分组，共 ${n} 个页面`, owner: '' }));
  }
  return fallback;
}

/** 前端路由分组：取路径中第一个有业务含义的段（如 /MonitoringAndForecasting/tideLevel → MonitoringAndForecasting） */
function routeGroupOf(path: string): string {
  const segs = path.split('/').filter(Boolean);
  if (segs.length === 0) return '首页';
  const generic = new Set(['index', 'home', 'list', 'detail', 'main', 'page', 'pages', 'views', 'edit', 'add']);
  const seg = segs.find((s) => !generic.has(s.toLowerCase()) && !s.startsWith(':')) ?? segs[0];
  return seg;
}

function deriveFlows(opts: { frontendPages: FrontendPageArchive[]; interfaces: InterfaceArchive[] }): BusinessFlow[] {
  // 旧实现按前端路由 / 后端模块分组生成“链路”，本质只是页面清单或接口清单，
  // 环节之间没有真实业务先后关系（例如 forecast 下 5 个环节都叫“预报”），会误导判断。
  // 业务流程链路改为人工定义或由智能体基于真实证据生成，自动导入不再伪造链路。
  return [];
  const flows: BusinessFlow[] = [];
  const ifaceById = new Map(opts.interfaces.map((a) => [a.interfaceId, a]));
  const usedNames = new Set<string>();
  const pushFlow = (f: BusinessFlow) => {
    if (!f.name || usedNames.has(f.name) || f.steps.length === 0) return;
    usedNames.add(f.name);
    flows.push(f);
  };
  const pagesWithApis = opts.frontendPages.filter((p) => p.apis.length > 0);

  const pageStep = (p: FrontendPageArchive): BusinessFlowStep => {
    const first = p.apis.find((a) => a.interfaceId);
    const iface = first?.interfaceId ? ifaceById.get(first.interfaceId) : undefined;
    const names = p.apis.slice(0, 3).map((a) => a.name || `${a.method} ${a.path}`).join('、');
    return {
      label: p.name || pageNameFromRoute(p.path),
      desc: `页面 ${p.path} 调用 ${p.apis.length} 个接口：${names}${p.apis.length > 3 ? ' 等' : ''}${iface ? `（主接口 ${iface.interfaceId} ${iface.name}）` : ''}`,
      interfaceId: first?.interfaceId,
    };
  };

  if (pagesWithApis.length > 0) {
    // 1) 按前端业务路由分组：每个业务域一条链路（覆盖主要业务，而不是只取前几个页面）
    const groups = new Map<string, FrontendPageArchive[]>();
    pagesWithApis.forEach((p) => {
      const g = routeGroupOf(p.path);
      const arr = groups.get(g) ?? [];
      arr.push(p);
      groups.set(g, arr);
    });
    const apiCount = (arr: FrontendPageArchive[]) => arr.reduce((s, p) => s + p.apis.length, 0);
    Array.from(groups.entries())
      .sort((a, b) => apiCount(b[1]) - apiCount(a[1]) || b[1].length - a[1].length)
      .slice(0, 10)
      .forEach(([group, pages], i) => {
        const total = apiCount(pages);
        const matched = new Set(pages.flatMap((p) => p.apis.map((a) => a.interfaceId).filter(Boolean)));
        pushFlow({
          id: `flow-group-${i + 1}`,
          name: `${group} 业务链路`,
          summary: `按前端路由「${group}」分组：${pages.length} 个页面、${total} 处接口调用${matched.size > 0 ? `、关联 ${matched.size} 个后端接口` : ''}`,
          steps: pages.slice(0, 10).map((p) => pageStep(p)),
        });
      });

    // 2) 调用量最大的几个单页链路（补充细节）
    [...pagesWithApis]
      .sort((a, b) => b.apis.length - a.apis.length)
      .slice(0, 4)
      .forEach((p, i) => {
        pushFlow({
          id: `flow-page-${i + 1}`,
          name: `${p.name || pageNameFromRoute(p.path)}（页面链路）`,
          summary: `前端页面 ${p.path}（${p.sourceFile}）调用 ${p.apis.length} 个接口`,
          steps: p.apis.slice(0, 8).map((a) => {
            const iface = a.interfaceId ? ifaceById.get(a.interfaceId) : undefined;
            return {
              label: a.name || `${a.method} ${a.path}`,
              desc: iface
                ? `${a.method} ${a.path} → ${iface.interfaceId} ${iface.name}：${iface.summary}`
                : `${a.method} ${a.path}（未匹配到后端接口）`,
              interfaceId: a.interfaceId,
            };
          }),
        });
      });
  }

  // 3) 链路仍偏少时，按后端模块补充（覆盖没有前端调用的业务模块）
  if (flows.length < 6) {
    const byModule = new Map<string, InterfaceArchive[]>();
    opts.interfaces.forEach((a) => {
      if (a.interfaceId.startsWith('FE-')) return;
      const arr = byModule.get(a.module) ?? [];
      arr.push(a);
      byModule.set(a.module, arr);
    });
    Array.from(byModule.entries())
      .sort((a, b) => b[1].length - a[1].length)
      .slice(0, 8 - flows.length)
      .forEach(([mod, apis], i) => {
        pushFlow({
          id: `flow-mod-${i + 1}`,
          name: `${mod.replace(/\s*模块$/, '')} 接口链路`,
          summary: `按后端模块聚合：${mod} 下共 ${apis.length} 个接口`,
          steps: apis.slice(0, 8).map((a) => ({
            label: a.name,
            desc: `${a.method} ${a.path}：${a.summary}`,
            interfaceId: a.interfaceId,
          })),
        });
      });
  }
  return flows.slice(0, 14);
}

function deriveRunbooks(opts: {
  setupSteps: string[];
  dependencies: string[];
  accessEntry?: string;
  interfaceCount: number;
  updatedAt: string;
}): OpsRunbook[] {
  const stepsText = opts.setupSteps.map((s, i) => `${i + 1}. ${s}`).join('\n') || '1. 见 README 或构建文件';
  const runbooks: OpsRunbook[] = [
    {
      id: 1,
      title: '本地启动与部署',
      category: '部署',
      content: [
        '【由导入解析自动生成，请人工确认后使用】',
        '',
        '## 启动步骤',
        stepsText,
        '',
        '## 依赖',
        opts.dependencies.slice(0, 10).join('、') || '见 pom.xml / package.json',
        '',
        '## 访问入口',
        opts.accessEntry || '见 README / 启动日志',
      ].join('\n'),
      severity: '中',
      owner: '自动生成',
      updatedAt: opts.updatedAt,
    },
    {
      id: 2,
      title: '服务健康检查与日志排查',
      category: '故障',
      content: [
        '【由导入解析自动生成，请人工确认后使用】',
        '',
        '## 检查顺序',
        `1. 访问入口是否可打开：${opts.accessEntry || '见 README / 启动日志'}`,
        `2. 后端服务是否存活：已解析 ${opts.interfaceCount} 个接口，可先用健康检查接口或 Swagger 页面确认`,
        '3. 查看启动日志：确认端口是否被占用、数据库/中间件连接是否成功',
        '4. 前端报错时：对照接口路径与后端 Controller 路径是否一致（注意 /api 前缀）',
      ].join('\n'),
      severity: '中',
      owner: '自动生成',
      updatedAt: opts.updatedAt,
    },
    {
      id: 3,
      title: '发布与回滚注意事项',
      category: '部署',
      content: [
        '【由导入解析自动生成，请人工确认后使用】',
        '',
        '## 发布前',
        '1. 后端执行 mvn -DskipTests package 生成可执行 jar（如为 Maven 项目）',
        '2. 前端执行 npm run build 生成静态资源（如为 Node 前端项目）',
        '3. 记录本次发布版本号与 commit，便于回滚',
        '',
        '## 回滚',
        '保留上一版本的构建产物与配置，出现问题时回退到上一版本并重启服务。',
      ].join('\n'),
      severity: '中',
      owner: '自动生成',
      updatedAt: opts.updatedAt,
    },
  ];
  return runbooks;
}

// ---------- 核心分析流水线（本地 / GitHub 共用） ----------

export interface AnalyzeMeta {
  rootName: string;
  sourceType: ImportSourceType;
  sourceUrl: string;
  projectName?: string;
  description?: string;
  owner?: string;
  changes?: ChangeRecord[];
  repoInfo?: ImportPreview['repoInfo'];
  /** 读取上限（GitHub 受限，本地可放大） */
  limits?: { controllers?: number; dtos?: number; frontend?: number; codeFiles?: number };
}

export async function analyzeSource(paths: string[], rawReadFile: (rel: string) => Promise<string>, meta: AnalyzeMeta): Promise<ImportPreview> {
  const limits = { controllers: 30, dtos: 240, frontend: 300, codeFiles: 260, ...(meta.limits ?? {}) };
  // 读取缓存：同一文件只读一次（前端解析、源码线索扫描、数据表识别共用）
  const fileCache = new Map<string, string>();
  const readFile = async (rel: string): Promise<string> => {
    const hit = fileCache.get(rel);
    if (hit !== undefined) return hit;
    const content = await rawReadFile(rel).catch(() => '');
    fileCache.set(rel, content);
    return content;
  };

  const findPath = (re: RegExp, maxDepth = 3) =>
    paths.find((p) => re.test(p) && p.split('/').length <= maxDepth);

  // 1) 基础文件读取
  const readmePath = paths.find((p) => /(^|\/)readme(\.md|\.txt)?$/i.test(p) && p.split('/').length <= 2) ?? findPath(/(^|\/)readme\.md$/i, 4);
  const readme = readmePath ? await readFile(readmePath).catch(() => '') : '';

  const pomPath = findPath(/(^|\/)pom\.xml$/);
  const pomXml = pomPath ? await readFile(pomPath).catch(() => '') : '';

  const pkgPath = findPath(/(^|\/)package\.json$/);
  const pkgText = pkgPath ? await readFile(pkgPath).catch(() => '') : '';
  const pkg = pkgText ? parsePackageJson(pkgText) : null;

  const ymlPath = paths.find((p) => /(^|\/)application(-prod)?\.(ya?ml|properties)$/.test(p) && p.split('/').length <= 6);
  const yml = ymlPath ? await readFile(ymlPath).catch(() => '') : '';

  const vitePath = findPath(/(^|\/)vite\.config\.(ts|js|mjs)$/);
  const viteConf = vitePath ? await readFile(vitePath).catch(() => '') : '';

  const pomInfo = pomXml ? extractPomInfo(pomXml) : { deps: [], dbs: [], springBoot: false };
  const ports = extractPorts(yml, viteConf, pkg);

  // 2) 技术栈 / 模块
  const hints = [...(pkg?.hints ?? [])];
  if (pomInfo.springBoot) hints.push('Spring Boot');
  const techStack = detectTechStack(paths, hints);
  const dirModules = detectModules(paths);

  // 3) 后端：DTO 字段 + Controller 接口
  const controllerPaths = paths.filter((p) => /Controller\.java$/i.test(p) && !IGNORED_DIRS.has(p.split('/')[0])).slice(0, limits.controllers);
  // 先读取 Controller 源码，收集其中引用到的自定义参数类型（@RequestBody / 查询对象等）
  const controllerSources: Array<{ p: string; src: string }> = [];
  const referencedTypes = new Set<string>();
  const controllerLoaded = await mapLimit(controllerPaths, 8, async (p) => ({ p, src: await readFile(p).catch(() => '') }));
  for (const { p, src } of controllerLoaded) {
    if (!src || !/@RestController|@Controller/.test(src)) continue;
    controllerSources.push({ p, src });
    // 方法参数里的自定义类型（大写开头、非 JDK 常见类型）都可能是 DTO / 实体
    for (const m of src.matchAll(/\(\s*(?:@\w+(?:\([^)]*\))?\s+)*([A-Z][A-Za-z0-9_$]*)\s+\w+\s*[,)]/g)) {
      const t = m[1];
      if (!SIMPLE_PARAM_TYPES.has(t)) referencedTypes.add(t);
    }
    for (const m of src.matchAll(/@RequestBody\s+(?:@\w+(?:\([^)]*\))?\s+)*([A-Z][A-Za-z0-9_$]*)\s+\w+/g)) {
      const t = m[1];
      if (!SIMPLE_PARAM_TYPES.has(t)) referencedTypes.add(t);
    }
  }
  // 候选 DTO 文件：优先读取被 Controller 引用的类型文件，再补充命名以 DTO/VO/Req/Query/Entity 结尾的类
  const javaPathByName = new Map<string, string>();
  for (const p of paths) {
    if (!/\.java$/i.test(p)) continue;
    const base = baseName(p).replace(/\.java$/i, '');
    if (!javaPathByName.has(base)) javaPathByName.set(base, p);
  }
  const dtoPaths: string[] = [];
  const seenDtoPaths = new Set<string>();
  for (const t of referencedTypes) {
    const p = javaPathByName.get(t);
    if (p && !seenDtoPaths.has(p)) {
      seenDtoPaths.add(p);
      dtoPaths.push(p);
    }
  }
  let extraDtoCount = 0;
  for (const p of paths) {
    if (extraDtoCount >= limits.dtos) break;
    if (!/\.java$/i.test(p)) continue;
    if (!/(Req|Request|DTO|Dto|VO|Vo|Param|Query|Command|Body|Entity|Model|DO|PO)\.java$/.test(p)) continue;
    if (seenDtoPaths.has(p)) continue;
    seenDtoPaths.add(p);
    dtoPaths.push(p);
    extraDtoCount++;
  }
  const classInfo = new Map<string, { fields: FieldDictItem[]; parent?: string }>();
  const dtoLoaded = await mapLimit(dtoPaths, 8, async (p) => ({ p, src: await readFile(p).catch(() => '') }));
  for (const { src } of dtoLoaded) {
    if (!src) continue;
    const clsName = /(?:class|record|enum)\s+(\w+)/.exec(src)?.[1];
    if (!clsName) continue;
    classInfo.set(clsName, parseJavaClass(src));
  }
  // Controller 内嵌的 record（如 public record MemorySaveDTO(...)）也要纳入字段索引
  for (const { src } of controllerSources) {
    const recRe = /\brecord\s+(\w+)\s*\(/g;
    let rm: RegExpExecArray | null;
    while ((rm = recRe.exec(src))) {
      const name = rm[1];
      if (classInfo.has(name)) continue;
      const parsed = parseJavaClass(src.slice(rm.index));
      if (parsed.fields.length > 0) classInfo.set(name, parsed);
    }
  }
  // 继承合并：父类字段在前，子类字段覆盖同名项（如 XxxQueryDTO extends PageQuery）
  const dtoFields = new Map<string, FieldDictItem[]>();
  const collectDtoFields = (name: string, seen: Set<string>): FieldDictItem[] => {
    if (seen.has(name)) return [];
    seen.add(name);
    const info = classInfo.get(name);
    if (!info) return [];
    const own = info.fields;
    if (!info.parent) return own;
    const parentFields = collectDtoFields(info.parent, seen);
    const ownNames = new Set(own.map((f) => f.name));
    return [...parentFields.filter((f) => !ownNames.has(f.name)), ...own];
  };
  for (const name of classInfo.keys()) {
    const fields = collectDtoFields(name, new Set());
    if (fields.length > 0) dtoFields.set(name, fields);
  }

  const endpoints: ParsedEndpoint[] = [];
  const sourceFiles = new Map<string, string>();
  for (const { p, src } of controllerSources) {
    const controller = baseName(p).replace(/\.java$/, '');
    sourceFiles.set(controller, p);
    endpoints.push(...parseController(src, controller, dtoFields));
  }
  const updatedAt = new Date().toISOString().slice(0, 19);
  const owner = meta.owner || pkg?.author || '导入解析';
  const interfaces = buildInterfaces(endpoints, sourceFiles, updatedAt, owner);

  // 4) 前端：页面路由 + API 调用
  // 优先读取路由文件、API 封装文件与页面组件，避免文件数截断时把路由/接口定义漏掉
  const frontendPriority = (p: string): number => {
    // 路由入口优先：React 的 App.tsx / main.tsx、Vue 的 router/index、Next 的 pages 等，
    // 否则文件多时（如 frontend-react 下 165 个文件）真正定义 <Route> 的文件会被截断掉。
    if (/(^|\/)(App|main)\.(tsx|jsx)$/i.test(p) || /(router|routes|route|menu|nav|sidebar)/i.test(p)) return 0;
    if (/(^|\/)(api|service|services|request|http|axios)(\/|\.|$)|servicePort/i.test(p)) return 1;
    if (/\.(vue|tsx|jsx)$/i.test(p)) return 2;
    return 3;
  };
  const frontendPaths = paths
    .filter(isFrontendSource)
    .map((p, i) => ({ p, i, score: frontendPriority(p) }))
    .sort((a, b) => a.score - b.score || a.i - b.i)
    .slice(0, limits.frontend)
    .map((x) => x.p);
  const loadedFrontend: Array<{ rel: string; src: string }> = [];
  const frontendLoaded = await mapLimit(frontendPaths, 8, async (p) => ({ rel: p, src: await readFile(p).catch(() => '') }));
  for (const { rel: p, src } of frontendLoaded) {
    if (!src) continue;
    // 跳过明显不是前端业务代码的文件（如纯配置文件）
    if (p.endsWith('.ts') && !/import\s|export\s|require\(/.test(src)) continue;
    loadedFrontend.push({ rel: p, src });
  }
  // 跨文件常量表（如 export const LOGIN_URL = "/login"），用于解析 path: LOGIN_URL 这类路由
  const constMap = new Map<string, string>();
  for (const f of loadedFrontend) {
    for (const m of f.src.matchAll(/\b(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*(?::\s*string\s*)?=\s*(["'`])([^"'`\n]+)\2/g)) {
      if (!constMap.has(m[1])) constMap.set(m[1], m[3]);
    }
  }
  const frontendFiles: FrontendFileInfo[] = loadedFrontend.map((f) => ({
    rel: f.rel,
    src: f.src,
    calls: extractFrontendApiCalls(f.src, f.rel),
    routes: extractFrontendRoutes(f.src, f.rel, constMap),
    routeEntries: extractFrontendRouteEntries(f.src, f.rel, constMap),
  }));
  const frontendPages = buildFrontendPages(frontendFiles);
  const routeTotal = new Set(frontendFiles.flatMap((f) => f.routes)).size;
  const allCalls: RawApiCall[] = [];
  const callSeen = new Set<string>();
  frontendFiles.forEach((f) =>
    f.calls.forEach((c) => {
      const k = `${c.method} ${c.path} ${c.sourceFile}`;
      if (!callSeen.has(k)) {
        callSeen.add(k);
        allCalls.push(c);
      }
    }),
  );

  // 5) 前后端关联：填充接口的 calledBy；未匹配的前端调用单独登记
  const unmatched = new Map<string, { method: HttpMethod; path: string; sources: string[] }>();
  for (const call of allCalls) {
    const matched = matchInterface(call, interfaces);
    const page = frontendPages.find((pg) => pg.apis.some((a) => a.method === call.method && a.path === call.path && a.sourceFile === call.sourceFile));
    const callerLabel = page ? `页面 ${page.path}（${call.sourceFile}）` : `前端 ${call.sourceFile}`;
    if (matched) {
      if (!matched.calledBy.includes(callerLabel)) matched.calledBy.push(callerLabel);
      if (page) {
        const api = page.apis.find((a) => a.method === call.method && a.path === call.path && a.sourceFile === call.sourceFile);
        if (api) api.interfaceId = matched.interfaceId;
      }
    } else {
      const k = `${call.method} ${call.path}`;
      const cur = unmatched.get(k) ?? { method: call.method, path: call.path, sources: [] };
      if (!cur.sources.includes(call.sourceFile)) cur.sources.push(call.sourceFile);
      unmatched.set(k, cur);
    }
  }
  // 同步前端页面里未匹配调用的 interfaceId（如果之后生成了 FE 接口）
  let feSeq = 0;
  const feInterfaces: InterfaceArchive[] = [];
  for (const u of Array.from(unmatched.values()).slice(0, 40)) {
    feSeq++;
    const interfaceId = `FE-${String(feSeq).padStart(3, '0')}`;
    feInterfaces.push({
      id: 5000 + feSeq,
      interfaceId,
      name: `前端调用 ${u.path.split('/').filter(Boolean).pop() ?? u.path}`,
      path: u.path,
      method: u.method,
      module: '前端 API 调用（未匹配后端）',
      summary: `前端发起的 ${u.method} ${u.path}，未匹配到后端 Controller 接口（可能是外部服务、网关前缀或路径写法不同）`,
      detailRules: `调用位置：${u.sources.slice(0, 5).join('、')}；如需追踪后端实现，请确认网关转发规则或后端路径前缀`,
      calls: [],
      calledBy: u.sources.slice(0, 5),
      relatedTables: [],
      fields: [],
      owner,
      status: '使用中',
      updatedAt,
      sourceFile: u.sources[0],
    });
    frontendPages.forEach((pg) =>
      pg.apis.forEach((a) => {
        if (a.method === u.method && a.path === u.path && u.sources.includes(a.sourceFile)) a.interfaceId = interfaceId;
      }),
    );
  }
  const allInterfaces = [...interfaces, ...feInterfaces];

  // 5.5) 源码线索扫描 + 数据表识别 + 模块地图（用于回答档案未记录但代码里真实存在的实现）
  const codeEvidence = await scanCodeEvidence(paths, readFile, limits.codeFiles);
  // 数据表：优先解析配置文件的数据源并连接数据库读取真实表；连接失败或无配置再回退源码实体 / SQL 推断
  const sourceTables = await scanDataTables(paths, readFile);
  let dataTables = sourceTables;
  let dbNote = sourceTables.length > 0
    ? `未在配置文件（application*.yml / properties）中找到 PostgreSQL / MySQL 数据源，已按源码实体 / SQL 推断 ${sourceTables.length} 张表`
    : '未在配置文件（application*.yml / properties）中找到数据源配置，源码中也未识别到实体或建表语句';
  let dbConfig: ProjectDbConfig | undefined;
  const dsFiles = paths
    .filter((p) => isDatasourceConfigPath(p) && p.split('/').length <= 9)
    .slice(0, 12);
  if (dsFiles.length > 0) {
    const dsContents = await Promise.all(
      dsFiles.map(async (p) => ({ path: p, content: await readFile(p).catch(() => '') })),
    );
    const envs = parseDatasourceEnvs(dsContents.filter((f) => f.content));
    const parsed = envs[0];
    const envList = envs.map((e) => ({
      name: e.name,
      url: e.url,
      username: e.username,
      password: e.password,
      sourceFile: e.sourceFile,
    }));
    if (parsed) {
      const resp = await inspectDatabase(parsed);
      const envPrefix = parsed.name && parsed.name !== '默认' ? `${parsed.name} 环境` : '';
      if (resp.ok) {
        const dbTables = dataTablesFromInspect(resp, meta.owner ?? '');
        if (dbTables.length > 0) {
          dataTables = dbTables;
          dbNote = `已连接${envPrefix}数据库 ${resp.dbName}（${resp.dbType}，${maskDbUrl(parsed.url)}）读取 ${dbTables.length} 张真实表`;
        } else {
          dbNote = `已连接${envPrefix}数据库 ${resp.dbName}，但库中未读取到表，已按源码实体 / SQL 推断 ${sourceTables.length} 张表`;
        }
        dbConfig = { ...buildDbConfig(parsed, resp, dbNote), envs: envList, activeEnv: parsed.name };
      } else {
        const reason = resp.error || '连接失败';
        dbNote = `${envPrefix}数据库连接失败（${reason}），已回退为按源码实体 / SQL 推断 ${sourceTables.length} 张表`;
        dbConfig = { ...buildDbConfig(parsed, undefined, dbNote), envs: envList, activeEnv: parsed.name };
      }
    } else {
      dbNote = sourceTables.length > 0
        ? `配置文件中未解析到 PostgreSQL / MySQL 数据源，已按源码实体 / SQL 推断 ${sourceTables.length} 张表`
        : '配置文件中未解析到 PostgreSQL / MySQL 数据源，源码中也未识别到实体或建表语句';
    }
  }
  const modules = deriveModulesFromData(allInterfaces, frontendPages, dirModules);

  // 6) 自动补全项目档案
  const readmeName = readmeTitle(readme);
  const projectName = meta.projectName || pkg?.name || pomInfo.artifactId || readmeName || meta.rootName;
  // 项目编码优先取 ASCII 的仓库名 / 包名 / 目录名；README 中文标题转不出编码时回退到目录名
  const codeSource = [meta.projectName, pkg?.name, pomInfo.artifactId, meta.rootName].find(
    (s) => !!s && /[a-z0-9]/i.test(s),
  ) ?? projectName;
  const projectCode = slugifyProjectCode(codeSource);
  const description =
    meta.description ||
    pkg?.description ||
    firstParagraph(readme) ||
    `从${meta.sourceType === 'github' ? ' GitHub ' : '本地文件夹'}导入的项目：${meta.rootName}`;

  const dependencies = [...pomInfo.deps, ...(pkg?.deps ?? [])].slice(0, 32);
  const hasBackend = endpoints.length > 0 || Boolean(pomXml) || Boolean(pomInfo.springBoot);
  const hasFrontend = frontendFiles.length > 0 || Boolean(pkg) || paths.some((p) => /\.(tsx|jsx|vue)$/.test(p));
  const frontendDir = pkgPath ? dirName(pkgPath) || undefined : frontendFiles[0] ? frontendFiles[0].rel.split('/').slice(0, -2).join('/') || undefined : undefined;
  const apiCallCount = allCalls.length;

  const setupSteps = deriveSetupSteps({
    readme,
    hasBackend,
    hasFrontend,
    pkg,
    frontendDir,
    backendPort: ports.backendPort,
    frontendPort: ports.frontendPort,
  });
  const accessEntry = deriveAccessEntry({
    readme,
    hasBackend,
    hasFrontend,
    backendPort: ports.backendPort,
    frontendPort: ports.frontendPort,
  });
  const glossary = extractGlossary(readme);
  const adrs = deriveAdrs({
    techStack,
    hasFrontend,
    hasBackend,
    dbs: pomInfo.dbs,
    apiCallCount,
    controllerCount: controllerPaths.length,
  });

  // 根据源码线索补充术语与架构决策（只基于扫描到的事实，并标注"源码扫描识别"）
  const topicStat = new Map<string, { count: number; files: Set<string>; terms: Map<string, number> }>();
  for (const ev of codeEvidence) {
    const st = topicStat.get(ev.topic) ?? { count: 0, files: new Set<string>(), terms: new Map<string, number>() };
    st.count++;
    st.files.add(ev.file);
    st.terms.set(ev.term, (st.terms.get(ev.term) ?? 0) + 1);
    topicStat.set(ev.topic, st);
  }
  const glossarySeen = new Set(glossary.map((g) => g.term.toLowerCase()));
  const addGlossary = (term: string, meaning: string) => {
    if (glossarySeen.has(term.toLowerCase())) return;
    glossary.push({ term, meaning });
    glossarySeen.add(term.toLowerCase());
  };
  const gm = topicStat.get('国密');
  if (gm) {
    const gmTerms = Array.from(gm.terms.keys());
    addGlossary('国密', `国产商用密码算法体系（SM2/SM3/SM4/SM9 等）。源码扫描在 ${gm.files.size} 个文件中发现相关实现线索（${gmTerms.slice(0, 8).join('、')}）。`);
    if (gmTerms.some((t) => /^sm2$/i.test(t))) addGlossary('SM2', '国密椭圆曲线公钥密码算法（GM/T 0003），用于数字签名与密钥交换；源码扫描识别到相关实现。');
    if (gmTerms.some((t) => /^sm3$/i.test(t))) addGlossary('SM3', '国密密码杂凑算法（GM/T 0004），用于摘要与完整性校验；源码扫描识别到相关实现。');
    if (gmTerms.some((t) => /^sm4$/i.test(t))) addGlossary('SM4', '国密分组密码算法（GM/T 0002），用于对称加密；源码扫描识别到相关实现。');
  }
  let adrSeq = adrs.length;
  const nextAdrCode = () => `ADR-${String(++adrSeq).padStart(3, '0')}`;
  const encTopic = topicStat.get('加密与签名');
  if (gm || encTopic) {
    const parts: string[] = [];
    if (gm) parts.push(`国密相关线索 ${gm.count} 处（${Array.from(gm.terms.keys()).slice(0, 6).join('、')}），涉及 ${gm.files.size} 个文件`);
    if (encTopic) parts.push(`加密/签名线索 ${encTopic.count} 处（${Array.from(encTopic.terms.keys()).slice(0, 6).join('、')}）`);
    const files = Array.from(new Set([...(gm?.files ?? []), ...(encTopic?.files ?? [])])).slice(0, 5);
    adrs.push({
      code: nextAdrCode(),
      title: '安全与加密实现（源码扫描识别）',
      decision: parts.join('；'),
      reason: `由导入时源码关键词扫描自动识别（${files.join('、')}）；具体算法选型、密钥管理与合规要求需人工确认`,
    });
  }
  const authTopic = topicStat.get('鉴权与安全');
  if (authTopic) {
    adrs.push({
      code: nextAdrCode(),
      title: '鉴权与权限控制（源码扫描识别）',
      decision: `源码中出现鉴权/权限相关线索 ${authTopic.count} 处（${Array.from(authTopic.terms.keys()).slice(0, 6).join('、')}）`,
      reason: `涉及 ${authTopic.files.size} 个文件，如 ${Array.from(authTopic.files).slice(0, 4).join('、')}；具体鉴权流程需结合接口档案确认`,
    });
  }
  const mwTopic = topicStat.get('数据与中间件');
  if (mwTopic && pomInfo.dbs.length === 0) {
    adrs.push({
      code: nextAdrCode(),
      title: '数据与中间件（源码扫描识别）',
      decision: `源码中出现数据存储/中间件线索（${Array.from(mwTopic.terms.keys()).slice(0, 6).join('、')}）`,
      reason: `涉及 ${mwTopic.files.size} 个文件，如 ${Array.from(mwTopic.files).slice(0, 4).join('、')}`,
    });
  }
  const architecture = deriveArchitecture({
    techStack,
    hasFrontend,
    hasBackend,
    dbs: pomInfo.dbs,
    frontendPages: frontendPages.length,
    apiCalls: apiCallCount,
    controllers: controllerPaths.length,
    interfaces: interfaces.length,
  });
  const chains = deriveChains({
    hasFrontend,
    hasBackend,
    dbs: pomInfo.dbs,
    frontendPages: frontendPages.length,
    apiCalls: apiCallCount,
    controllers: controllerPaths.length,
    // 真实可见页面（隐藏/弃用路由已在解析阶段排除）+ 真实接口，生成贴合实际业务的链路
    realPages: frontendPages.map((p) => ({
      name: p.name,
      path: p.path,
      apiPaths: (p.apis ?? []).map((a) => a.path),
    })),
    realInterfaces: allInterfaces.map((i) => ({
      name: i.name,
      path: i.path,
      method: i.method,
    })),
  });
  const flows = deriveFlows({ frontendPages, interfaces: allInterfaces }).map((f) => ({ ...f, projectCode }));
  const runbooks = deriveRunbooks({
    setupSteps,
    dependencies,
    accessEntry,
    interfaceCount: interfaces.length,
    updatedAt,
  }).map((r) => ({ ...r, projectCode }));

  return {
    sourceType: meta.sourceType,
    sourceUrl: meta.sourceUrl,
    projectCode,
    projectName,
    description,
    owner,
    techStack,
    modules,
    setupSteps,
    dependencies,
    accessEntry,
    glossary,
    adrs,
    architecture,
    chains,
    interfaces: allInterfaces,
    changes: (meta.changes ?? []).map((c) => ({ ...c, projectCode })),
    flows,
    runbooks,
    frontendPages,
    codeEvidence,
    dataTables,
    dbNote,
    dbConfig,
    repoInfo: meta.repoInfo,
    stats: {
      backendFiles: controllerPaths.length,
      frontendFiles: frontendFiles.length,
      routes: Math.max(frontendPages.length, routeTotal),
      apiCalls: apiCallCount,
      codeEvidence: codeEvidence.length,
    },
  };
}

// ---------- GitHub 地址导入 ----------

const GH_API = 'https://api.github.com';

/** 解析 GitHub 地址：支持 https://github.com/owner/repo、github.com/owner/repo、owner/repo（可带 .git） */
export function parseGithubInput(input: string): { owner: string; repo: string } | null {
  const s = input.trim().replace(/\/+$/, '');
  if (!s) return null;
  const m = /(?:github\.com\/)?([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:\/(?:tree|blob)\/.*)?$/.exec(s);
  if (!m) return null;
  if (!m[1] || !m[2]) return null;
  return { owner: m[1], repo: m[2] };
}

async function ghFetch<T>(path: string, token?: string): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json' };
  if (token?.trim()) headers.Authorization = `Bearer ${token.trim()}`;
  let res: Response;
  try {
    res = await fetch(`${GH_API}${path}`, { headers });
  } catch {
    throw new Error('请求 GitHub 失败：网络不可达或被拦截，请检查网络后重试');
  }
  if (!res.ok) {
    let msg = '';
    try {
      const j = (await res.json()) as { message?: string };
      msg = j.message ?? '';
    } catch {
      // ignore
    }
    if (res.status === 404) throw new Error('仓库不存在，或它是私有仓库（私有仓库需要在下方填写 GitHub Token）');
    if (res.status === 401) throw new Error('GitHub Token 无效或已过期');
    if (res.status === 403 && /rate limit/i.test(msg)) {
      throw new Error('触发了 GitHub 匿名访问限流（每小时 60 次），请填写 GitHub Token 后重试');
    }
    if (res.status === 403) throw new Error(`无权访问该仓库（403）：${msg || '请检查 Token 权限'}`);
    throw new Error(`GitHub 接口返回错误（${res.status}）：${msg || res.statusText}`);
  }
  return (await res.json()) as T;
}

function decodeBase64Utf8(b64: string): string {
  try {
    const clean = b64.replace(/\s/g, '');
    const bin = atob(clean);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return '';
  }
}

function classifyChangeType(msg: string): ChangeType {
  if (/^(fix|hotfix)|修复|根治|纠正|修正|报错|异常|失败|崩溃|错位|裁切|不生效|失效|不再|避免/i.test(msg)) return '修复';
  if (/新增|实现|支持|增加|添加|接入|引入|扩展/.test(msg)) return '新增';
  if (/删除|移除|下线|去掉|撤掉|清理/.test(msg)) return '删除';
  if (/重构|改造|重做|改用|换成|迁移|拆分|抽取|统一|升级/.test(msg)) return '重构';
  if (/配置|部署|docker|compose|ci|脚本|依赖|环境变量|镜像/i.test(msg)) return '配置';
  return '修改';
}

interface GhRepo {
  full_name: string;
  name: string;
  description: string | null;
  language: string | null;
  stargazers_count: number;
  default_branch: string;
  html_url: string;
  topics?: string[];
  owner?: { login?: string };
}

interface GhTree {
  tree?: Array<{ path: string; type: string }>;
  truncated?: boolean;
}

export interface GhCommit {
  sha: string;
  commit: { message: string; author: { name: string; date: string } };
  author?: { login?: string } | null;
}

/**
 * 拉取仓库提交记录。
 * - 有 Token：并发分页拉取，上限 50 页（5000 条），满足"读全部"的诉求。
 * - 无 Token：匿名限流每小时 60 次，入库还要请求文件树/文件/diff，故上限 12 页（1200 条）。
 *   这是为了让公开仓库也能在限流内完成解析；自检有意填写 Token 即可拉全量。
 * 分批并发（每批 4 页）替代串行，速度提升约 4 倍；单页失败（限流/网络）跳过不中断。
 */
export async function fetchAllGithubCommits(
  owner: string,
  repo: string,
  token?: string,
  onProgress?: (done: number, total: number) => void,
): Promise<GhCommit[]> {
  const maxPages = token?.trim() ? 50 : 12;
  const collected: GhCommit[] = [];
  let stop = false;

  for (let start = 1; start <= maxPages && !stop; start += 4) {
    const batchPages = Array.from({ length: 4 }, (_, k) => start + k).filter((p) => p <= maxPages);
    const results = await Promise.all(
      batchPages.map(async (page) => {
        try {
          return await ghFetch<GhCommit[]>(`/repos/${owner}/${repo}/commits?per_page=100&page=${page}`, token);
        } catch {
          return null; // 限流或单页失败：跳过，不影响其它页
        }
      }),
    );
    results.forEach((batch) => {
      if (!Array.isArray(batch)) return;
      if (batch.length === 0) { stop = true; return; }
      collected.push(...batch);
      if (batch.length < 100) stop = true; // 最后一页
    });
    onProgress?.(Math.min(start + 3, maxPages), maxPages);
  }

  // 同一提交可能被并发页重复返回，按 sha 去重并按时间倒序
  const seen = new Set<string>();
  return collected
    .filter((c) => (c.sha && !seen.has(c.sha)) && (seen.add(c.sha), true))
    .sort((a, b) => {
      const da = a.commit?.author?.date ?? '';
      const db = b.commit?.author?.date ?? '';
      return db.localeCompare(da);
    });
}

interface GhContent {
  content?: string;
  encoding?: string;
}

interface GhCommitDetail {
  sha: string;
  files?: Array<{
    filename: string;
    previous_filename?: string;
    status?: string;
    patch?: string;
  }>;
}

/** 并发受限的 map（用于拉取提交 diff，避免触发 GitHub 限流） */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

/** 把 GitHub 提交详情里的 files[].patch 拼成统一 diff 文本 */
function buildGithubDiff(files: NonNullable<GhCommitDetail['files']>): string {
  const parts: string[] = [];
  for (const f of files) {
    if (!f.filename || !f.patch) continue;
    const prev = f.previous_filename || f.filename;
    const a = f.status === 'added' ? '/dev/null' : `a/${prev}`;
    const b = f.status === 'removed' ? '/dev/null' : `b/${f.filename}`;
    parts.push(`diff --git a/${prev} b/${f.filename}\n--- ${a}\n+++ ${b}\n${f.patch}`);
  }
  return parts.join('\n');
}

/** 从 GitHub 仓库导入（公开仓库匿名即可，私有仓库需 Token；Token 只用于本次请求不保存） */
export async function importFromGitHub(
  input: string,
  token?: string,
  onProgress?: (msg: string) => void,
): Promise<ImportPreview> {
  const parsed = parseGithubInput(input);
  if (!parsed) throw new Error('地址格式不对：请输入 https://github.com/owner/repo 或 owner/repo');
  const { owner, repo } = parsed;

  const meta = await ghFetch<GhRepo>(`/repos/${owner}/${repo}`, token);
  const branch = meta.default_branch || 'main';

  // 文件树
  let tree: GhTree = { tree: [] };
  try {
    tree = await ghFetch<GhTree>(`/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, token);
  } catch {
    tree = { tree: [] };
  }
  const paths = (tree.tree ?? [])
    .filter((t) => t.type === 'blob')
    .map((t) => normalizeSlashes(t.path))
    .filter((p) => !p.split('/').some((seg) => IGNORED_DIRS.has(seg)));

  // 全部提交 → 变更记录（GitHub API 每页最多 100 条，这里逐页拉全；50 页保护上限）
  let changes: ChangeRecord[] = [];
  let commits: GhCommit[] = [];
  const projectCode = slugifyProjectCode(meta.name || repo);
  try {
    onProgress?.('正在拉取提交记录…');
    commits = await fetchAllGithubCommits(owner, repo, token, (done, total) => {
      onProgress?.(`正在拉取提交记录 ${done}/${total} 页…`);
    });
    onProgress?.(`已拉取 ${commits.length} 条提交，正在解析源码…`);
    changes = commits.map((c, i) => {
      const msg = (c.commit?.message ?? '').trim();
      const [title, ...rest] = msg.split(/\r?\n/);
      const body = rest.join('\n').trim();
      // 保留完整 ISO 时区（如 ...Z），不能截成无时区字符串：
      // 无时区的 "2026-12-18T02:51:23" 会被 new Date() 当成本地时间，与本地 git 导入（带 Z）显示差 8 小时
      const date = new Date(c.commit?.author?.date ?? Date.now()).toISOString();
      const author = c.author?.login ?? c.commit?.author?.name ?? 'unknown';
      return {
        id: i + 1,
        projectCode,
        changeNo: `CHG-${c.sha.slice(0, 7)}`,
        summary: (title || '(无提交说明)').slice(0, 200),
        changeType: classifyChangeType(title || ''),
        reason: body || title || '',
        source: 'GitHub 提交记录导入',
        requester: author,
        author,
        reviewer: '',
        commitHash: c.sha.slice(0, 7),
        branch,
        affectedApis: [],
        affectedPages: [],
        breaking: /BREAKING|不兼容|破坏性/.test(msg),
        notes: '',
        status: '已发布',
        version: branch,
        createdAt: date,
        publishedAt: date,
      } as ChangeRecord;
    });
  } catch {
    changes = [];
  }

  // 拉取最近若干提交的逐行 diff（files[].patch），写入变更记录的 diff 字段供「代码对比」展示
  if (changes.length > 0) {
    const shaByHash = new Map(commits.map((c) => [c.sha.slice(0, 7), c.sha]));
    const targets = changes.slice(0, 10);
    try {
      await mapLimit(targets, 3, async (chg) => {
        const fullSha = shaByHash.get(chg.commitHash);
        if (!fullSha) return;
        try {
          const detail = await ghFetch<GhCommitDetail>(`/repos/${owner}/${repo}/commits/${fullSha}`, token);
          const files = detail.files ?? [];
          if (files.length > 0) {
            chg.changedFiles = files.slice(0, 40).map((f) => f.filename);
          }
          const diff = buildGithubDiff(files);
          if (diff) chg.diff = diff.length > 24000 ? diff.slice(0, 24000) + '\n...（diff 过长已截断）' : diff;
        } catch {
          // 单个提交详情拉取失败（限流/网络）忽略，保留提交记录
        }
      });
    } catch {
      // 忽略 diff 拉取失败
    }
  }

  // 文件读取：公开仓库优先走 raw.githubusercontent（不占 API 限流），私有仓库带 Token 走 contents API
  const rawBase = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}`;
  const readFile = async (rel: string): Promise<string> => {
    if (!token?.trim()) {
      try {
        const res = await fetch(`${rawBase}/${rel.split('/').map(encodeURIComponent).join('/')}`);
        if (!res.ok) return '';
        return await res.text();
      } catch {
        return '';
      }
    }
    try {
      const file = await ghFetch<GhContent>(
        `/repos/${owner}/${repo}/contents/${rel.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(branch)}`,
        token,
      );
      return file.content ? decodeBase64Utf8(file.content) : '';
    } catch {
      return '';
    }
  };

  const preview = await analyzeSource(paths, readFile, {
    rootName: repo,
    sourceType: 'github',
    sourceUrl: meta.html_url || `https://github.com/${owner}/${repo}`,
    projectName: meta.name || repo,
    description: (meta.description ?? '').trim() || undefined,
    owner: meta.owner?.login ?? owner,
    changes,
    repoInfo: {
      fullName: meta.full_name,
      language: meta.language ?? '',
      stars: meta.stargazers_count ?? 0,
      defaultBranch: branch,
      htmlUrl: meta.html_url,
    },
    limits: { controllers: 40, dtos: 240, frontend: 300, codeFiles: 120 },
  });

  return preview;
}

// ---------- 本地 VCS 历史（git reflog / svn wc.db） ----------
/** 本地 VCS 历史同步上限：尽量同步全部版本，设置较高上限避免极端情况内存溢出 */
const MAX_LOCAL_HISTORY = 2000;

/** 解析 .git/logs/HEAD（reflog）：提取本地提交记录（作者、时间、说明、commit hash） */
function parseGitReflog(text: string, headRef: string): ChangeRecord[] {
  const branch = headRef.startsWith('ref:')
    ? headRef.replace(/^ref:\s*refs\/heads\//, '').trim()
    : 'HEAD';
  const out: ChangeRecord[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/).filter(Boolean);
  // reflog 按时间正序写入，从后往前取最新提交
  for (let i = lines.length - 1; i >= 0 && out.length < 100; i--) {
    const m = /^([0-9a-f]{40}) ([0-9a-f]{40}) (.+?) <([^>]*)> (\d+) ([+-]\d{4})\t(.*)$/.exec(lines[i]);
    if (!m) continue;
    const newSha = m[2];
    const name = m[3].trim() || 'unknown';
    const ts = Number(m[5]);
    const msg = m[7].trim();
    if (/^0+$/.test(newSha) || seen.has(newSha)) continue;
    if (!/^commit(\s|:)/.test(msg)) continue;
    const subject = msg.replace(/^commit(?:\s*\([^)]*\))?:\s*/, '').trim() || '(无提交说明)';
    seen.add(newSha);
    const date = new Date(ts * 1000).toISOString();
    out.push({
      id: out.length + 1,
      changeNo: `CHG-${newSha.slice(0, 7)}`,
      summary: subject.slice(0, 200),
      changeType: classifyChangeType(subject),
      reason: subject,
      source: 'git 本地历史自动采集',
      requester: name,
      author: name,
      reviewer: '',
      commitHash: newSha.slice(0, 7),
      branch,
      affectedApis: [],
      affectedPages: [],
      breaking: /BREAKING|不兼容|破坏性/.test(msg),
      notes: '来自本地 .git/logs/HEAD（reflog）；逐行代码对比可在源码仓库执行 git show 查看',
      status: '已发布',
      version: branch,
      createdAt: date,
      publishedAt: date,
    });
  }
  return out;
}

/** 解析 SVN 工作副本 NODES 表：按最后变更版本聚合为变更记录（含改动文件清单） */
function parseSvnNodes(rows: Array<Record<string, SqliteValue>>): ChangeRecord[] {
  const byRev = new Map<number, { author: string; date: number; files: string[] }>();
  for (const r of rows) {
    if (String(r.kind ?? '') !== 'file') continue;
    if (Number(r.op_depth ?? 0) !== 0) continue;
    const rev = Number(r.changed_revision ?? 0);
    if (!rev) continue;
    const rel = normalizeSlashes(String(r.local_relpath ?? ''));
    if (!rel) continue;
    const g = byRev.get(rev) ?? {
      author: String(r.changed_author ?? '').trim() || 'unknown',
      date: Number(r.changed_date ?? 0),
      files: [],
    };
    g.files.push(rel);
    const d = Number(r.changed_date ?? 0);
    if (d > g.date) g.date = d;
    byRev.set(rev, g);
  }
  const revs = [...byRev.entries()].sort((a, b) => b[0] - a[0]).slice(0, MAX_LOCAL_HISTORY);
  return revs.map(([rev, g], i) => {
    const files = [...g.files].sort();
    const first = files[0] ? baseName(files[0]) : '';
    const summary = files.length <= 1
      ? `SVN r${rev}：修改 ${first}`
      : `SVN r${rev}：${first} 等 ${files.length} 个文件变更`;
    const date = g.date ? new Date(Math.floor(g.date / 1000)).toISOString() : new Date().toISOString();
    const preview = files.slice(0, 8).join('、');
    return {
      id: i + 1,
      changeNo: `CHG-r${rev}`,
      summary: summary.slice(0, 200),
      changeType: '修改',
      reason: `由本地 SVN 工作副本（.svn/wc.db）自动采集：该版本共 ${files.length} 个文件变更（${preview}${files.length > 8 ? ' 等' : ''}）。SVN 工作副本不保存提交说明与逐行 diff，可在 SVN 服务器或 TortoiseSVN 查看 r${rev} 日志。`,
      source: 'SVN 工作副本自动采集',
      requester: g.author,
      author: g.author,
      reviewer: '',
      commitHash: `r${rev}`,
      branch: 'svn',
      affectedApis: [],
      affectedPages: [],
      breaking: false,
      notes: `涉及 ${files.length} 个文件`,
      status: '已发布',
      version: `r${rev}`,
      createdAt: date,
      publishedAt: date,
      changedFiles: files.slice(0, 40),
    } as ChangeRecord;
  });
}

/** 从本地文件夹里的 .git / .svn 元数据提取历史记录（找不到时返回空数组） */
async function collectLocalVcsChanges(
  vcsFiles: Map<string, File>,
): Promise<{ changes: ChangeRecord[]; vcs: 'git' | 'svn' | 'none'; note: string }> {
  const readText = async (key: string): Promise<string> => {
    const f = vcsFiles.get(key);
    if (!f) return '';
    return readTextFile(f, 2_000_000);
  };

  // 1) SVN：.svn/wc.db（SQLite）
  const svnDbs = [...vcsFiles.keys()].filter((k) => /(^|\/)\.svn\/wc\.db$/.test(k));
  if (svnDbs.length > 0) {
    const all: ChangeRecord[] = [];
    for (const dbKey of svnDbs.slice(0, 3)) {
      try {
        const f = vcsFiles.get(dbKey)!;
        const buf = new Uint8Array(await f.arrayBuffer());
        const rows = readSqliteTable(buf, 'NODES');
        all.push(...parseSvnNodes(rows));
      } catch {
        // 单个 wc.db 解析失败不影响导入
      }
    }
    all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const uniq: ChangeRecord[] = [];
    const seen = new Set<string>();
    for (const c of all) {
      const key = `${c.commitHash}:${c.changedFiles?.length ?? 0}:${c.createdAt}`;
      if (seen.has(key)) continue;
      seen.add(key);
      uniq.push(c);
    }
    const sliced = uniq.slice(0, MAX_LOCAL_HISTORY).map((c, i) => ({ ...c, id: i + 1 }));
    return {
      changes: sliced,
      vcs: 'svn',
      note: sliced.length > 0 ? `检测到 SVN 工作副本（.svn/wc.db），已同步 ${sliced.length} 个版本变更记录` : '检测到 SVN 工作副本，但未解析到版本记录',
    };
  }

  // 2) Git：.git/logs/HEAD（reflog）
  const reflogs = [...vcsFiles.keys()].filter((k) => /(^|\/)\.git\/logs\/HEAD$/.test(k));
  if (reflogs.length > 0) {
    const all: ChangeRecord[] = [];
    for (const key of reflogs.slice(0, 3)) {
      const root = key.replace(/logs\/HEAD$/, '');
      const [reflog, headRef] = await Promise.all([readText(key), readText(`${root}HEAD`)]);
      all.push(...parseGitReflog(reflog, headRef.trim()));
    }
    all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const sliced = all.slice(0, MAX_LOCAL_HISTORY).map((c, i) => ({ ...c, id: i + 1 }));
    return {
      changes: sliced,
      vcs: 'git',
      note: sliced.length > 0
        ? `检测到 Git 仓库（.git），已从 reflog 同步 ${sliced.length} 条本地提交记录`
        : '检测到 Git 仓库，但 reflog 中没有本地提交记录（新 clone 的仓库历史在 pack 中，建议用 GitHub 地址导入获取完整提交与 diff）',
    };
  }

  return { changes: [], vcs: 'none', note: '' };
}

// ---------- 本地文件夹导入（浏览器本地扫描，不上传代码） ----------

function readTextFile(file: File, maxBytes = 400_000): Promise<string> {
  return new Promise((resolve) => {
    if (file.size > maxBytes) {
      resolve('');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => resolve('');
    reader.readAsText(file, 'utf-8');
  });
}

/**
 * 扫描本地项目文件夹（<input type="file" webkitdirectory> 或拖拽文件夹）：
 * 读取前端/后端源码与配置（README / package.json / pom.xml / Controller / DTO / 前端页面），全部在浏览器本地完成。
 */
export async function scanLocalFolder(fileList: FileList | File[]): Promise<ImportPreview> {
  const all = Array.from(fileList);
  if (all.length === 0) throw new Error('没有读到文件，请重新选择项目文件夹');

  // 统一成「相对项目根目录」的路径
  const raw = all.map((f) => {
    const rel = normalizeSlashes((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name);
    return { file: f, rel };
  });

  // 先收集 VCS 元数据（.git / .svn），它们不参与源码扫描，但用于同步本地提交历史
  const vcsFiles = new Map<string, File>();
  raw.forEach((e) => {
    const segs = e.rel.split('/');
    const rel = segs.length > 1 ? segs.slice(1).join('/') : segs[0];
    if (!rel) return;
    if (rel.split('/').some((seg) => seg === '.git' || seg === '.svn')) vcsFiles.set(rel, e.file);
  });

  const entries = raw.filter((e) => {
    const segs = e.rel.split('/');
    return !segs.some((s) => IGNORED_DIRS.has(s));
  });

  if (entries.length === 0) throw new Error('所选文件夹里没有可识别的源码文件（已忽略 node_modules/.git/target 等目录）');

  const rootName = entries[0].rel.includes('/') ? entries[0].rel.split('/')[0] : 'local-project';
  const byRel = new Map<string, File>();
  const paths: string[] = [];
  entries.forEach((e) => {
    const segs = e.rel.split('/');
    const rel = segs.length > 1 ? segs.slice(1).join('/') : segs[0];
    if (!rel) return;
    paths.push(rel);
    byRel.set(rel, e.file);
  });

  const readFile = (rel: string): Promise<string> => {
    const f = byRel.get(rel);
    if (!f) return Promise.resolve('');
    return readTextFile(f);
  };

  // 同步本地 git / svn 历史（变更记录）
  const vcsResult = await collectLocalVcsChanges(vcsFiles).catch(() => ({ changes: [] as ChangeRecord[], vcs: 'none' as const, note: '' }));

  const preview = await analyzeSource(paths, readFile, {
    rootName,
    sourceType: 'local',
    sourceUrl: `本地文件夹：${rootName}`,
    owner: '本地导入',
    changes: vcsResult.changes,
  });

  // 把 VCS 同步结果挂到预览上，导入预览面板展示
  preview.vcsNote = vcsResult.note;
  preview.vcsType = vcsResult.vcs;
  return preview;
}
