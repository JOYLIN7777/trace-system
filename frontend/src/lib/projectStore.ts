/**
 * 项目仓库：只保存用户新建/导入的真实项目（localStorage 离线缓存，服务端 user_data_store 持久化）。
 * 系统不提供任何内置样例项目。
 */
import { getStoredUser } from '@/lib/auth';
import { canAccessProject } from '@/lib/projectAccess';
import type {
  ProjectArchive, ArchiveStatus, ModuleItem, AdrItem, ArchitectureChain, FrontendPageArchive,
  InterfaceArchive, ChangeRecord, OpsRunbook, BusinessFlow, CodeEvidence, DataTableArchive, ProjectDbConfig,
} from '@/types';

const STORAGE_KEY = 'trace-user-projects';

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
  sourceType?: 'manual' | 'local' | 'github' | 'svn';
  sourceUrl?: string;
}

/** 校验项目编码：小写字母、数字、短横线，2-40位 */
export function validateProjectCode(code: string): string | null {
  const c = code.trim();
  if (!c) return '项目编码不能为空';
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(c)) return '项目编码只能用小写字母、数字、短横线，2-40位，且以字母或数字开头';
  if (readStore().some((p) => p.projectCode === c)) return `项目编码「${c}」已存在，换一个`;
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

/** 项目列表变更事件名：侧栏等跨组件视图监听后刷新 */
export const PROJECTS_CHANGED_EVENT = 'trace-projects-changed';

function writeStore(list: ProjectArchive[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // 存储不可用（隐私模式等）时静默降级为仅本次会话有效
  }
  // 通知所有监听视图刷新（侧栏项目树、项目列表等），避免删除/导入后界面残留旧项目
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PROJECTS_CHANGED_EVENT));
  }
}

/** 兼容旧调用：系统不再提供内置样例项目 */
export function builtinProjectCodes(): string[] {
  return [];
}

/** 兼容旧调用：所有项目都是用户新建/导入的真实项目 */
export function isBuiltinProject(_code: string): boolean {
  return false;
}

/** 兼容旧调用：不再有可恢复的内置样例项目 */
export function getDeletedBuiltinProjects(): ProjectArchive[] {
  return [];
}

/** 兼容旧调用：不再有可恢复的内置样例项目 */
export function restoreBuiltinProjects() {
  // 无操作
}

/** 当前账号可访问的项目（按创建时间倒序） */
export function getUserProjects(): ProjectArchive[] {
  return readStore()
    .filter((p) => canAccessProject(p))
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

/** 全部可访问项目 */
export function getAllProjects(): ProjectArchive[] {
  return getUserProjects();
}

/** 按编码读取项目原始记录（不做权限过滤，用于判断「无权限」还是「不存在」） */
export function findProjectRaw(code: string | undefined): ProjectArchive | null {
  if (!code) return null;
  return readStore().find((p) => p.projectCode === code) ?? null;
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
    createdBy: getStoredUser()?.username,
  };
  const list = readStore();
  list.push(project);
  writeStore(list);
  return project;
}

/** 更新项目档案字段（智能体补全档案、人工编辑、从数据库同步数据表时使用） */
export function updateProject(code: string, patch: Partial<ProjectArchive>): ProjectArchive | null {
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

/** 读取项目档案 */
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

/** 删除项目：从列表移除，并清理该项目的档案、助手对话与滚动位置（removeItem 会同步删除服务端） */
export function deleteProject(code: string) {
  writeStore(readStore().filter((p) => p.projectCode !== code));
  const map = readArchives();
  if (map[code]) {
    delete map[code];
    writeArchives(map);
  }
  try {
    localStorage.removeItem(`trace-ai-chat-v1:${code}`);
    const raw = localStorage.getItem('trace-ai-scroll');
    if (raw) {
      const obj = JSON.parse(raw) as Record<string, unknown>;
      if (obj && typeof obj === 'object') {
        let changed = false;
        for (const k of Object.keys(obj)) {
          if (k === code || k.startsWith(`${code}|`)) {
            delete obj[k];
            changed = true;
          }
        }
        if (changed) localStorage.setItem('trace-ai-scroll', JSON.stringify(obj));
      }
    }
  } catch {
    // 存储不可用时忽略
  }
}

/** 兼容旧调用：删除项目 */
export function deleteUserProject(code: string) {
  deleteProject(code);
}

/** 项目规模统计（与 lib/project.ts 的 listProjectSummaries 同口径） */
export function scopeCounts(code: string) {
  const a = getUserArchive(code);
  const tables = readStore().find((p) => p.projectCode === code)?.dataTables?.length ?? 0;
  return {
    interfaces: a.interfaces.length,
    changes: a.changes.length,
    runbooks: a.runbooks.length,
    flows: a.flows.length,
    tables,
  };
}
