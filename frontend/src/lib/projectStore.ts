/**
 * 项目仓库：内置样例项目（mock）+ 用户在浏览器里新建/导入的项目（localStorage 持久化）。
 * 后端就绪后，这一层替换为 /api/projects 的读写即可，页面组件不用改。
 */
import {
  projectArchives,
  interfaceArchives,
  changeRecords,
  opsRunbooks,
  businessFlows,
  dataTables,
} from '@/api/mock';
import type {
  ProjectArchive, ArchiveStatus, ModuleItem, AdrItem, ArchitectureChain, FrontendPageArchive,
  InterfaceArchive, ChangeRecord, OpsRunbook, BusinessFlow, CodeEvidence, DataTableArchive, ProjectDbConfig,
} from '@/types';

const STORAGE_KEY = 'trace-user-projects';
const HIDDEN_KEY = 'trace-deleted-projects';
const OVERRIDE_KEY = 'trace-builtin-overrides';

/** 内置样例项目的本地覆盖（如从数据库同步后的 dataTables / dbConfig），不修改 mock 源数据 */
function readOverrides(): Record<string, Partial<ProjectArchive>> {
  try {
    const raw = localStorage.getItem(OVERRIDE_KEY);
    if (!raw) return {};
    const obj = JSON.parse(raw);
    return obj && typeof obj === 'object' ? (obj as Record<string, Partial<ProjectArchive>>) : {};
  } catch {
    return {};
  }
}

function writeOverrides(map: Record<string, Partial<ProjectArchive>>) {
  try {
    localStorage.setItem(OVERRIDE_KEY, JSON.stringify(map));
  } catch {
    // 忽略
  }
}

/** 新建项目表单 */
export interface CreateProjectInput {
  projectCode: string;
  projectName: string;
  description: string;
  owner: string;
  status?: ArchiveStatus;
  techStack: string[];
  modules?: ModuleItem[];
  glossary?: Array<{ term: string; meaning: string }>;
  setupSteps?: string[];
  dependencies?: string[];
  accessEntry?: string;
  adrs?: AdrItem[];
  architecture?: string;
  chains?: ArchitectureChain[];
  frontendPages?: FrontendPageArchive[];
  codeEvidence?: CodeEvidence[];
  dataTables?: DataTableArchive[];
  dbConfig?: ProjectDbConfig;
  sourceType?: 'manual' | 'local' | 'github';
  sourceUrl?: string;
}

/** 校验项目编码：小写字母、数字、短横线，2-40位 */
export function validateProjectCode(code: string): string | null {
  const c = code.trim();
  if (!c) return '项目编码不能为空';
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(c)) return '项目编码只能用小写字母、数字、短横线，2-40位，且以字母或数字开头';
  if (getAllProjects().some((p) => p.projectCode === c)) return `项目编码「${c}」已存在，换一个`;
  return null;
}

function readStore(): ProjectArchive[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? (list as ProjectArchive[]) : [];
  } catch {
    return [];
  }
}

function writeStore(list: ProjectArchive[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // 存储不可用（隐私模式等）时静默降级为仅本次会话有效
  }
}

/** 被用户删除的内置样例项目编码（内置项目也可删除，记录在这里以便恢复） */
function readHidden(): string[] {
  try {
    const raw = localStorage.getItem(HIDDEN_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeHidden(list: string[]) {
  try {
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(list));
  } catch {
    // 忽略
  }
}

/** 内置样例项目编码列表（来自 mock） */
export function builtinProjectCodes(): string[] {
  return projectArchives.map((p) => p.projectCode);
}

export function isBuiltinProject(code: string): boolean {
  return projectArchives.some((p) => p.projectCode === code);
}

/** 被删除的内置样例项目（用于「恢复示例项目」） */
export function getDeletedBuiltinProjects(): ProjectArchive[] {
  const hidden = new Set(readHidden());
  return projectArchives.filter((p) => hidden.has(p.projectCode));
}

/** 恢复全部被删除的内置样例项目 */
export function restoreBuiltinProjects() {
  writeHidden([]);
}

/** 用户自建/导入的项目 */
export function getUserProjects(): ProjectArchive[] {
  return readStore();
}

/** 全部项目：内置样例在前（已删除的内置样例不返回，应用本地覆盖），自建项目按创建时间倒序在后 */
export function getAllProjects(): ProjectArchive[] {
  const hidden = new Set(readHidden());
  const overrides = readOverrides();
  const user = getUserProjects().sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  const builtin = projectArchives
    .filter((p) => !hidden.has(p.projectCode))
    .map((p) => (overrides[p.projectCode] ? { ...p, ...overrides[p.projectCode], projectCode: p.projectCode, id: p.id } : p));
  return [...builtin, ...user];
}

export function isUserProject(code: string): boolean {
  return readStore().some((p) => p.projectCode === code);
}

/** 新建项目：写入 localStorage 并返回项目档案 */
export function createProject(input: CreateProjectInput): ProjectArchive {
  const now = new Date().toISOString();
  const project: ProjectArchive = {
    id: Date.now(),
    projectCode: input.projectCode.trim(),
    projectName: input.projectName.trim(),
    description: input.description.trim(),
    owner: input.owner.trim() || '未指定',
    status: input.status ?? '使用中',
    techStack: input.techStack.map((t) => t.trim()).filter(Boolean),
    moduleCount: input.modules?.length ?? 0,
    createdAt: now,
    modules: input.modules?.filter((m) => m.name.trim()) ?? [],
    glossary: input.glossary?.filter((g) => g.term.trim()) ?? [],
    setupSteps: input.setupSteps?.filter(Boolean) ?? [],
    dependencies: input.dependencies?.filter(Boolean) ?? [],
    accessEntry: input.accessEntry?.trim() || undefined,
    adrs: input.adrs?.filter((a) => a.code.trim() || a.title.trim()) ?? [],
    architecture: input.architecture?.trim() || undefined,
    chains: input.chains ?? [],
    frontendPages: input.frontendPages ?? [],
    codeEvidence: input.codeEvidence ?? [],
    dataTables: input.dataTables ?? [],
    dbConfig: input.dbConfig,
    sourceType: input.sourceType ?? 'manual',
    sourceUrl: input.sourceUrl,
  };
  const list = readStore();
  list.push(project);
  writeStore(list);
  return project;
}

/** 更新项目档案字段（智能体补全档案、人工编辑、从数据库同步数据表时使用）；内置样例写入本地覆盖 */
export function updateProject(code: string, patch: Partial<ProjectArchive>): ProjectArchive | null {
  if (isBuiltinProject(code)) {
    const base = projectArchives.find((p) => p.projectCode === code);
    if (!base) return null;
    const overrides = readOverrides();
    const merged: ProjectArchive = {
      ...base,
      ...(overrides[code] ?? {}),
      ...patch,
      projectCode: base.projectCode,
      id: base.id,
    };
    if (patch.modules) merged.moduleCount = patch.modules.length;
    overrides[code] = merged;
    writeOverrides(overrides);
    return merged;
  }
  const list = readStore();
  const idx = list.findIndex((p) => p.projectCode === code);
  if (idx < 0) return null;
  const merged: ProjectArchive = { ...list[idx], ...patch, projectCode: list[idx].projectCode, id: list[idx].id };
  if (patch.modules) merged.moduleCount = patch.modules.length;
  list[idx] = merged;
  writeStore(list);
  return merged;
}

/** 导入 JSON 项目档案（结构同 ProjectArchive，至少要有 projectCode / projectName） */
export function importProject(raw: unknown): ProjectArchive {
  if (!raw || typeof raw !== 'object') throw new Error('不是合法的 JSON 对象');
  const r = raw as Partial<ProjectArchive>;
  if (!r.projectCode || !r.projectName) throw new Error('缺少必填字段：projectCode / projectName');
  const err = validateProjectCode(r.projectCode);
  if (err) throw new Error(err);
  const project: ProjectArchive = {
    id: Date.now(),
    projectCode: r.projectCode.trim(),
    projectName: r.projectName.trim(),
    description: r.description ?? '',
    owner: r.owner ?? '未指定',
    status: r.status ?? '使用中',
    techStack: Array.isArray(r.techStack) ? r.techStack : [],
    moduleCount: r.modules?.length ?? r.moduleCount ?? 0,
    createdAt: r.createdAt ?? new Date().toISOString(),
    architecture: r.architecture,
    chains: r.chains ?? [],
    modules: r.modules ?? [],
    setupSteps: r.setupSteps ?? [],
    glossary: r.glossary ?? [],
    dependencies: r.dependencies ?? [],
    accessEntry: r.accessEntry,
    adrs: r.adrs ?? [],
    frontendPages: r.frontendPages ?? [],
    codeEvidence: r.codeEvidence ?? [],
    dataTables: r.dataTables ?? [],
    dbConfig: r.dbConfig,
    sourceType: r.sourceType ?? 'manual',
    sourceUrl: r.sourceUrl,
  };
  const list = readStore();
  list.push(project);
  writeStore(list);
  return project;
}

// ---------- 自建项目的档案（接口/变更/运维/链路），按项目编码分桶存储 ----------

export interface UserArchive {
  interfaces: InterfaceArchive[];
  changes: ChangeRecord[];
  runbooks: OpsRunbook[];
  flows: BusinessFlow[];
}

const ARCHIVE_KEY = 'trace-user-archives';

function readArchives(): Record<string, UserArchive> {
  try {
    const raw = localStorage.getItem(ARCHIVE_KEY);
    if (!raw) return {};
    const obj = JSON.parse(raw);
    return obj && typeof obj === 'object' ? (obj as Record<string, UserArchive>) : {};
  } catch {
    return {};
  }
}

function writeArchives(map: Record<string, UserArchive>) {
  try {
    localStorage.setItem(ARCHIVE_KEY, JSON.stringify(map));
  } catch {
    // 存储不可用时忽略
  }
}

/** 读取自建项目/导入项目的档案（内置样例不从这里读） */
export function getUserArchive(code: string): UserArchive {
  const a = readArchives()[code];
  return {
    interfaces: Array.isArray(a?.interfaces) ? a!.interfaces : [],
    changes: Array.isArray(a?.changes) ? a!.changes : [],
    runbooks: Array.isArray(a?.runbooks) ? a!.runbooks : [],
    flows: Array.isArray(a?.flows) ? a!.flows : [],
  };
}

/** 写入/合并自建项目的档案 */
export function saveUserArchive(code: string, archive: Partial<UserArchive>) {
  const map = readArchives();
  const cur = map[code] ?? { interfaces: [], changes: [], runbooks: [], flows: [] };
  map[code] = {
    interfaces: archive.interfaces ?? cur.interfaces,
    changes: archive.changes ?? cur.changes,
    runbooks: archive.runbooks ?? cur.runbooks,
    flows: archive.flows ?? cur.flows,
  };
  writeArchives(map);
}

/** 删除项目：自建项目直接移除；内置样例项目记录到隐藏列表（可恢复），同时清理其档案 */
export function deleteProject(code: string) {
  if (isBuiltinProject(code)) {
    const hidden = readHidden();
    if (!hidden.includes(code)) {
      hidden.push(code);
      writeHidden(hidden);
    }
  } else {
    writeStore(readStore().filter((p) => p.projectCode !== code));
  }
  const map = readArchives();
  if (map[code]) {
    delete map[code];
    writeArchives(map);
  }
}

/** 兼容旧调用：删除项目（现在内置样例也可删除） */
export function deleteUserProject(code: string) {
  deleteProject(code);
}

/** 项目规模统计（与 lib/project.ts 的 listProjectSummaries 同口径） */
export function scopeCounts(code: string) {
  const def = projectArchives[0].projectCode;
  if (code !== def) {
    const a = getUserArchive(code);
    return {
      interfaces: a.interfaces.length,
      changes: a.changes.length,
      runbooks: a.runbooks.length,
      flows: a.flows.length,
      tables: 0,
    };
  }
  return {
    interfaces: interfaceArchives.filter((a) => (a.projectCode ?? def) === code).length,
    changes: changeRecords.filter((c) => (c.projectCode ?? def) === code).length,
    runbooks: opsRunbooks.filter((r) => (r.projectCode ?? def) === code).length,
    flows: businessFlows.filter((f) => (f.projectCode ?? def) === code).length,
    tables: dataTables.length,
  };
}
