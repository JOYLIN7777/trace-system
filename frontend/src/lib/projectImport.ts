/**
 * 项目导入：
 * 1) GitHub 地址导入——调用 GitHub 公开 API 读取仓库信息、文件树、README、Controller 源码与最近提交，生成项目档案；
 * 2) 本地文件夹导入——浏览器本地扫描（webkitdirectory，不上传代码），识别技术栈、模块、Controller 接口。
 * 与 DeepWiki 等同类工具的「Add Repo（仓库地址 / 本地目录）」思路一致；纯前端实现，无需后端。
 */
import { getAllProjects } from '@/lib/projectStore';
import type { ChangeRecord, ChangeType, FieldDictItem, HttpMethod, InterfaceArchive, ModuleItem } from '@/types';

export type ImportSourceType = 'github' | 'local';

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
  interfaces: InterfaceArchive[];
  changes: ChangeRecord[];
  /** 仓库补充信息（star / 语言 / 默认分支等） */
  repoInfo?: { fullName: string; language: string; stars: number; defaultBranch: string; htmlUrl: string };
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

// ---------- 技术栈识别 ----------

const IGNORED_DIRS = new Set([
  'node_modules', '.git', '.svn', '.hg', 'target', 'dist', 'build', 'out', '.idea', '.vscode',
  '.next', '.nuxt', 'coverage', 'vendor', '.gradle', '.mvn', '__pycache__', '.venv', 'venv', 'bin', 'obj',
]);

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
  // 去掉被更具体技术覆盖的泛化项
  if (set.has('React') && set.has('Node.js')) set.delete('Node.js');
  return Array.from(set).slice(0, 8);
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

// ---------- Spring Controller 解析（与 scripts/generate_rag_archive.py 同思路） ----------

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
const SKIP_PARAM_TYPES = new Set(['HttpServletRequest', 'HttpServletResponse', 'HttpSession', 'Principal', 'Authentication', 'Model', 'ModelMap']);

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

function parseParams(paramText: string): FieldDictItem[] {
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
    const ptype = tokens[tokens.length - 2];
    let pname = tokens[tokens.length - 1];
    if (SKIP_PARAM_TYPES.has(ptype)) continue;

    const named =
      /@(?:RequestParam|PathVariable|RequestPart|RequestHeader)\(\s*(?:name|value)\s*=\s*"([^"]+)"/.exec(p) ??
      /@(?:RequestParam|PathVariable|RequestPart|RequestHeader)\("([^"]+)"/.exec(p);
    if (named) pname = named[1];

    let required = !!kind && !kind.startsWith('请求头');
    if (/required\s*=\s*false|defaultValue/.test(p)) required = false;
    if (kind.startsWith('请求体')) required = true;
    fields.push({ name: pname, type: ptype, required, description: kind || '方法参数' });
  }
  return fields;
}

function parseController(src: string, controller: string, sourceFile: string): ParsedEndpoint[] {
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
    const preStart = Math.max(body.lastIndexOf('}', m.index) , body.lastIndexOf(';', m.index), prevEnd - 1) + 1;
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
    const fields = parseParams(paramText);
    if (fields.length > 0) rules.push(`参数：${fields.map((f) => `${f.name}（${f.required ? '必填' : '选填'}）`).join('、')}`);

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
  // sourceFile 仅用于后续组装，挂在返回值外由调用方补齐
  void sourceFile;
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
  let sectionLevel = 0; // 0 表示当前不在启动相关章节内
  let inCode = false;
  let buf: string[] = [];
  const flush = () => {
    if (buf.length > 0) {
      steps.push(buf.join('\n'));
      buf = [];
    }
  };
  for (const line of lines) {
    // 代码块优先判断：块内的 "# 注释" 不能当成标题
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
        // 启动章节内的子标题（如「方式 A / 方式 B」）：继续留在本节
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

interface GhCommit {
  sha: string;
  commit: { message: string; author: { name: string; date: string } };
  author?: { login?: string } | null;
}

interface GhContent {
  content?: string;
  encoding?: string;
}

/** 从 GitHub 仓库导入（公开仓库匿名即可，私有仓库需 Token；Token 只用于本次请求不保存） */
export async function importFromGitHub(input: string, token?: string): Promise<ImportPreview> {
  const parsed = parseGithubInput(input);
  if (!parsed) throw new Error('地址格式不对：请输入 https://github.com/owner/repo 或 owner/repo');
  const { owner, repo } = parsed;

  const meta = await ghFetch<GhRepo>(`/repos/${owner}/${repo}`, token);
  const branch = meta.default_branch || 'main';
  const projectCode = slugifyProjectCode(meta.name);

  // 文件树
  let tree: GhTree = { tree: [] };
  try {
    tree = await ghFetch<GhTree>(`/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, token);
  } catch {
    tree = { tree: [] };
  }
  const paths = (tree.tree ?? []).filter((t) => t.type === 'blob').map((t) => t.path);

  // README（可选）
  let readme = '';
  try {
    const rd = await ghFetch<GhContent>(`/repos/${owner}/${repo}/readme`, token);
    readme = rd.content ? decodeBase64Utf8(rd.content) : '';
  } catch {
    readme = '';
  }

  // 最近提交 → 变更记录（最多 100 条）
  let changes: ChangeRecord[] = [];
  try {
    const commits = await ghFetch<GhCommit[]>(`/repos/${owner}/${repo}/commits?per_page=100`, token);
    changes = commits.map((c, i) => {
      const msg = (c.commit?.message ?? '').trim();
      const [title, ...rest] = msg.split(/\r?\n/);
      const body = rest.join('\n').trim();
      const date = (c.commit?.author?.date ?? new Date().toISOString()).slice(0, 19);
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

  // Controller 源码（最多取 8 个）→ 接口档案
  const controllerPaths = paths.filter((p) => /Controller\.java$/.test(p) && !IGNORED_DIRS.has(p.split('/')[0])).slice(0, 8);
  const endpoints: ParsedEndpoint[] = [];
  const sourceFiles = new Map<string, string>();
  for (const p of controllerPaths) {
    try {
      const file = await ghFetch<GhContent>(`/repos/${owner}/${repo}/contents/${encodeURIComponent(p).replace(/%2F/g, '/')}?ref=${encodeURIComponent(branch)}`, token);
      const src = file.content ? decodeBase64Utf8(file.content) : '';
      if (!src) continue;
      const controller = p.split('/').pop()!.replace(/\.java$/, '');
      sourceFiles.set(controller, p);
      endpoints.push(...parseController(src, controller, p));
    } catch {
      // 单个文件失败不影响整体导入
    }
  }
  const interfaces = buildInterfaces(endpoints, sourceFiles, new Date().toISOString().slice(0, 19), meta.owner?.login ?? 'GitHub');

  const projectName = meta.name || repo;
  const description = (meta.description ?? '').trim() || firstParagraph(readme) || `从 GitHub 导入的项目：${meta.full_name}`;

  return {
    sourceType: 'github',
    sourceUrl: meta.html_url || `https://github.com/${owner}/${repo}`,
    projectCode,
    projectName,
    description,
    owner: meta.owner?.login ?? owner,
    techStack: detectTechStack(paths, meta.language ? [meta.language] : []),
    modules: detectModules(paths),
    setupSteps: extractSetupSteps(readme),
    interfaces,
    changes,
    repoInfo: {
      fullName: meta.full_name,
      language: meta.language ?? '',
      stars: meta.stargazers_count ?? 0,
      defaultBranch: branch,
      htmlUrl: meta.html_url,
    },
  };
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
 * 只读取文件名与少量小文本文件（README / package.json / pom.xml / Controller.java），全部在浏览器本地完成。
 */
export async function scanLocalFolder(fileList: FileList | File[]): Promise<ImportPreview> {
  const all = Array.from(fileList);
  if (all.length === 0) throw new Error('没有读到文件，请重新选择项目文件夹');

  // 统一成「相对项目根目录」的路径
  const entries = all
    .map((f) => {
      const rel = ((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name).replace(/\\/g, '/');
      return { file: f, rel };
    })
    .filter((e) => {
      const segs = e.rel.split('/');
      return !segs.some((s) => IGNORED_DIRS.has(s));
    });

  if (entries.length === 0) throw new Error('所选文件夹里没有可识别的源码文件（已忽略 node_modules/.git/target 等目录）');

  const rootName = entries[0].rel.includes('/') ? entries[0].rel.split('/')[0] : 'local-project';
  const paths = entries.map((e) => {
    const segs = e.rel.split('/');
    return segs.length > 1 ? segs.slice(1).join('/') : segs[0];
  });

  const hints: string[] = [];
  let projectName = rootName;
  let description = '';
  let owner = '';

  // package.json
  const pkg = entries.find((e) => /(^|\/)package\.json$/.test(e.rel) && e.rel.split('/').length <= 3);
  if (pkg) {
    try {
      const j = JSON.parse(await readTextFile(pkg.file)) as {
        name?: string; description?: string; author?: string | { name?: string };
        dependencies?: Record<string, string>; devDependencies?: Record<string, string>;
      };
      if (j.name) projectName = j.name;
      if (j.description) description = j.description;
      if (typeof j.author === 'string') owner = j.author;
      else if (j.author?.name) owner = j.author.name;
      const deps = { ...(j.dependencies ?? {}), ...(j.devDependencies ?? {}) };
      if (deps.react) hints.push('React');
      if (deps.vue) hints.push('Vue');
      if (deps.vite) hints.push('Vite');
      if (deps.next) hints.push('Next.js');
      if (deps.express || deps.koa || deps.fastify) hints.push('Node.js');
      if (deps.typescript) hints.push('TypeScript');
      if (deps.tailwindcss) hints.push('Tailwind CSS');
    } catch {
      // 忽略解析失败
    }
  }

  // pom.xml
  const pom = entries.find((e) => /(^|\/)pom\.xml$/.test(e.rel) && e.rel.split('/').length <= 3);
  if (pom) {
    const xml = await readTextFile(pom.file);
    const artifact = /<artifactId>([^<]+)<\/artifactId>/.exec(xml);
    if (artifact && projectName === rootName) projectName = artifact[1];
    if (/spring-boot/i.test(xml)) hints.push('Spring Boot');
    if (/mybatis/i.test(xml)) hints.push('MyBatis');
    if (/postgresql/i.test(xml)) hints.push('PostgreSQL');
    if (/mysql/i.test(xml)) hints.push('MySQL');
    if (/redis/i.test(xml)) hints.push('Redis');
    if (/elasticsearch/i.test(xml)) hints.push('Elasticsearch');
  }

  // README
  const readmeEntry = entries.find((e) => /(^|\/)readme(\.md|\.txt)?$/i.test(e.rel) && e.rel.split('/').length <= 2);
  let readme = '';
  if (readmeEntry) {
    readme = await readTextFile(readmeEntry.file);
    if (!description) description = firstParagraph(readme);
  }

  // Controller 接口解析（最多 20 个文件）
  const controllerEntries = entries.filter((e) => /Controller\.java$/.test(e.rel)).slice(0, 20);
  const endpoints: ParsedEndpoint[] = [];
  const sourceFiles = new Map<string, string>();
  for (const e of controllerEntries) {
    const src = await readTextFile(e.file);
    if (!src || !/@RestController|@Controller/.test(src)) continue;
    const controller = e.rel.split('/').pop()!.replace(/\.java$/, '');
    const rel = e.rel.split('/').slice(1).join('/');
    sourceFiles.set(controller, rel);
    endpoints.push(...parseController(src, controller, rel));
  }
  const projectCode = slugifyProjectCode(projectName);
  const updatedAt = new Date().toISOString().slice(0, 19);
  const interfaces = buildInterfaces(endpoints, sourceFiles, updatedAt, owner || '本地导入');

  return {
    sourceType: 'local',
    sourceUrl: `本地文件夹：${rootName}`,
    projectCode,
    projectName,
    description: description || `从本地文件夹导入的项目：${rootName}（共 ${paths.length} 个文件）`,
    owner: owner || '本地导入',
    techStack: detectTechStack(paths, hints),
    modules: detectModules(paths),
    setupSteps: extractSetupSteps(readme),
    interfaces,
    changes: [],
  };
}
