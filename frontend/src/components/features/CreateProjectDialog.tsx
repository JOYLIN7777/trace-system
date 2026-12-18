import { useEffect, useRef, useState } from 'react';
import {
  Plus, Upload, CheckCircle2, AlertCircle, Github, FolderOpen, Loader2, Star, GitBranch,
  Sparkles, Globe,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { InfoHint } from '@/components/ui/InfoHint';
import {
  createProject, importProject, validateProjectCode, saveUserArchive,
  type CreateProjectInput,
} from '@/lib/projectStore';
import {
  importFromGitHub, scanLocalFolder, analyzeSource, type ImportPreview,
} from '@/lib/projectImport';
import { apiRequest } from '@/lib/auth';
import { analyzeProjectWithAgent } from '@/lib/archiveEnrich';
import { isAgentConfigured, loadAgentConfig } from '@/lib/agent';
import { dataTablesFromInspect, inspectDatabase } from '@/lib/dbInspect';
import { invalidateKnowledgeIndex } from '@/lib/knowledge';
import { resolveEmbeddingConfig, syncProjectRag } from '@/lib/rag';
import { flushNow } from '@/lib/sync';
import { useImportTaskStore } from '@/stores/importTask';
import type { ArchiveStatus, ProjectDbEnv } from '@/types';
import { cn } from '@/lib/utils';

const TEXTAREA_CLS =
  'w-full rounded-md border border-input bg-card px-3 py-2 text-sm shadow-soft transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1';

const SAMPLE_JSON = `{
  "projectCode": "demo-order",
  "projectName": "订单中心",
  "description": "订单创建、支付回调与履约状态流转服务",
  "owner": "张三",
  "status": "使用中",
  "techStack": ["Spring Boot", "MySQL", "Redis"],
  "modules": [
    { "name": "order-api", "desc": "订单对外接口", "owner": "张三" }
  ],
  "glossary": [
    { "term": "履约单", "meaning": "订单支付成功后生成的执行单据" }
  ],
  "setupSteps": ["安装 JDK 17 与 Maven", "执行 db/schema.sql 初始化库表"],
  "dependencies": ["MySQL 8.0", "Redis 7"],
  "accessEntry": "http://localhost:8081",
  "adrs": [
    { "code": "ADR-001", "title": "订单号使用雪花算法", "decision": "全局唯一且趋势递增", "reason": "避免分库分表后主键冲突" }
  ]
}`;

// import 模式不再在UI提供入口，仅保留内部类型以兼容历史深链与既有处理逻辑
type Mode = 'github' | 'local' | 'svn' | 'svn-url' | 'create' | 'import';

const MODES: Array<{ key: Mode; label: string; icon: typeof Github }> = [
  { key: 'github', label: 'GitHub 地址导入', icon: Github },
  { key: 'local', label: '本地文件夹导入', icon: FolderOpen },
  { key: 'svn-url', label: 'SVN 地址导入', icon: GitBranch },
  { key: 'svn', label: 'SVN 工作副本导入', icon: FolderOpen },
  { key: 'create', label: '手动填写', icon: Plus },
];

interface FormState {
  projectCode: string;
  projectName: string;
  owner: string;
  status: ArchiveStatus;
  description: string;
  techStack: string;
  modules: string;
  glossary: string;
  setupSteps: string;
  dependencies: string;
  accessEntry: string;
}

const EMPTY_FORM: FormState = {
  projectCode: '',
  projectName: '',
  owner: '',
  status: '使用中',
  description: '',
  techStack: '',
  modules: '',
  glossary: '',
  setupSteps: '',
  dependencies: '',
  accessEntry: '',
};

function splitPairs(text: string): Array<[string, string]> {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(/[|｜]/).map((s) => s.trim());
      return [parts[0] ?? '', parts.slice(1).join(' ').trim()] as [string, string];
    });
}

function splitList(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function splitTags(text: string): string[] {
  return text
    .split(/[,，、;；]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 导入预览卡片：GitHub / 本地文件夹共用 */
/** 合并术语：保留自动解析/源码扫描识别出的术语，再追加 AI 补充的（按术语名去重） */
function mergeGlossary(
  base: Array<{ term: string; meaning: string }>,
  extra?: Array<{ term: string; meaning: string }>,
): Array<{ term: string; meaning: string }> {
  if (!extra || extra.length === 0) return base;
  const seen = new Set(base.map((g) => g.term.trim().toLowerCase()));
  const merged = [...base];
  for (const g of extra) {
    const k = g.term.trim().toLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    merged.push(g);
  }
  return merged.slice(0, 40);
}

/** 合并业务链路：保留自动生成的链路（按路由分组/模块），再追加 AI 补充的（按名称去重） */
function mergeFlows(base: ImportPreview['flows'], extra?: ImportPreview['flows']): ImportPreview['flows'] {
  if (!extra || extra.length === 0) return base;
  const seen = new Set(base.map((f) => f.name.trim().toLowerCase()));
  const merged = [...base];
  for (const f of extra) {
    const k = f.name.trim().toLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    merged.push(f);
  }
  return merged.slice(0, 16);
}

function ImportPreviewCard({
  preview, enriched, onPickEnv, envBusy,
}: {
  preview: ImportPreview;
  enriched?: boolean;
  onPickEnv?: (env: ProjectDbEnv) => void;
  envBusy?: boolean;
}) {
  const metrics: Array<{ label: string; value: number }> = [
    { label: '后端接口', value: preview.interfaces.length },
    { label: '前端路由', value: Math.max(preview.frontendPages.length, preview.stats?.routes ?? 0) },
    { label: '业务链路', value: preview.flows.length },
    { label: '运维手册', value: preview.runbooks.length },
    { label: '提交记录', value: preview.changes.length },
    { label: '模块', value: preview.modules.length },
    { label: '术语', value: preview.glossary.length },
    { label: '架构决策', value: preview.adrs.length },
  ];
  return (
    <div className="rounded-xl border bg-muted/20 p-4">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[15px] font-semibold">{preview.projectName}</span>
            <span className="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-primary">
              {preview.projectCode}
            </span>
            <Badge variant="outline" className="text-[10px] font-normal">
              {preview.sourceType === 'github' ? 'GitHub 导入' : '本地文件夹导入'}
            </Badge>
            {enriched && (
              <Badge variant="secondary" className="gap-0.5 px-1.5 py-0 text-[10px] font-normal">
                <Sparkles className="h-2.5 w-2.5" /> AI 已补全
              </Badge>
            )}
          </div>
          <p className="mt-1.5 line-clamp-2 text-xs leading-5 text-muted-foreground">
            {preview.description || '暂无描述'}
          </p>
          {preview.sourceType === 'github' && preview.repoInfo && (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
              <span className="font-mono">{preview.repoInfo.fullName}</span>
              {preview.repoInfo.language && <span>{preview.repoInfo.language}</span>}
              <span className="inline-flex items-center gap-1"><Star className="h-3 w-3" /> {preview.repoInfo.stars}</span>
              <span className="inline-flex items-center gap-1"><GitBranch className="h-3 w-3" /> {preview.repoInfo.defaultBranch}</span>
            </div>
          )}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-4 gap-2 border-t pt-3 text-center">
        {metrics.map((s) => (
          <div key={s.label}>
            <div className="text-[16px] font-bold leading-none tabular-nums">{s.value}</div>
            <div className="mt-1 text-[11px] text-muted-foreground">{s.label}</div>
          </div>
        ))}
      </div>

      {preview.stats && (
        <div className="mt-2.5 space-y-1.5">
          <p className="text-[11px] leading-5 text-muted-foreground">
            源码扫描：后端 {preview.stats.backendFiles} 个文件 · 前端 {preview.stats.frontendFiles} 个文件 ·
            {' '}{preview.stats.routes} 条路由 · {preview.stats.apiCalls} 处 API 调用 · {preview.codeEvidence.length} 条源码线索
          </p>
          {preview.stats.backendFiles === 0 && (
            <p className="rounded-md border border-warning/30 bg-warning/10 px-2.5 py-1.5 text-[11px] leading-5 text-warning">
              未发现后端源码（Controller），接口档案与前后端关联为空。请选择同时包含后端与前端（或它们上级目录）的文件夹重新导入。
            </p>
          )}
          {preview.stats.frontendFiles === 0 && preview.stats.backendFiles > 0 && (
            <p className="rounded-md border border-warning/30 bg-warning/10 px-2.5 py-1.5 text-[11px] leading-5 text-warning">
              未发现前端源码（.vue/.tsx/.js 等），路由页面与前端 API 调用为空。请选择同时包含前端与后端（或它们上级目录）的文件夹重新导入。
            </p>
          )}
          {preview.vcsNote && (
            <p className="rounded-md border border-primary/20 bg-primary/5 px-2.5 py-1.5 text-[11px] leading-5 text-primary">
              {preview.vcsNote}
            </p>
          )}
          {preview.dbNote && (
            <p
              className={
                preview.dataTables.some((t) => t.source === 'db')
                  ? 'rounded-md border border-emerald-500/25 bg-emerald-500/5 px-2.5 py-1.5 text-[11px] leading-5 text-emerald-700'
                  : 'rounded-md border bg-muted/40 px-2.5 py-1.5 text-[11px] leading-5 text-muted-foreground'
              }
            >
              数据表：{preview.dbNote}
            </p>
          )}
          {preview.dbConfig?.envs && preview.dbConfig.envs.length > 1 && (
            <div className="rounded-md border px-2.5 py-2">
              <div className="text-[11px] font-medium">数据库环境</div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {preview.dbConfig.envs.map((env) => {
                  const active = preview.dbConfig?.activeEnv === env.name;
                  return (
                    <button
                      key={env.name}
                      type="button"
                      disabled={envBusy}
                      onClick={() => onPickEnv?.(env)}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] transition-colors',
                        active ? 'border-primary bg-primary/10 font-medium text-primary' : 'bg-card hover:border-primary/40',
                      )}
                    >
                      {envBusy && active && <Loader2 className="h-3 w-3 animate-spin" />}
                      {env.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {preview.techStack.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {preview.techStack.map((t) => (
            <Badge key={t} variant="secondary" className="text-[11px] font-normal">{t}</Badge>
          ))}
        </div>
      )}

      {preview.modules.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {preview.modules.slice(0, 8).map((m) => (
            <span key={m.name} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              {m.name}
            </span>
          ))}
          {preview.modules.length > 8 && (
            <span className="text-[10px] text-muted-foreground">+{preview.modules.length - 8}</span>
          )}
        </div>
      )}

      {preview.frontendPages.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {preview.frontendPages.slice(0, 8).map((pg) => (
            <span
              key={pg.path}
              title={`${pg.name}（${pg.sourceFile}）`}
              className="inline-flex items-center gap-1 rounded bg-teal-500/10 px-1.5 py-0.5 text-[10px] text-teal-700"
            >
              <Globe className="h-2.5 w-2.5" /> {pg.path} · {pg.apis.length} 接口
            </span>
          ))}
          {preview.frontendPages.length > 8 && (
            <span className="text-[10px] text-muted-foreground">+{preview.frontendPages.length - 8}</span>
          )}
        </div>
      )}

      <p className="mt-3 flex items-center gap-1 text-[11px] leading-5 text-muted-foreground">
        导入结果将保存到服务端数据库
        <InfoHint label="保存说明">
          保存到服务端 <strong>user_data_store</strong> 表，登录同一账号的不同端口/浏览器自动同步，本机浏览器仅作离线缓存。保存内容：项目信息、接口档案、前端页面与前后端关联、业务链路、运维手册、术语、架构决策与提交记录。
        </InfoHint>
      </p>
    </div>
  );
}

/** 预览 + AI 补全操作（GitHub / 本地文件夹共用） */
function ImportPreviewPanel({
  preview, enriching, enriched, onEnrich, onBackground, onPickEnv, envBusy,
}: {
  preview: ImportPreview;
  enriching: boolean;
  enriched: boolean;
  onEnrich: () => void;
  onBackground: () => void;
  onPickEnv?: (env: ProjectDbEnv) => void;
  envBusy?: boolean;
}) {
  return (
    <>
      <ImportPreviewCard preview={preview} enriched={enriched} onPickEnv={onPickEnv} envBusy={envBusy} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={onEnrich} disabled={enriching} className="gap-1.5">
            {enriching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 text-primary" />}
            {enriching ? 'AI 正在分析项目…' : enriched ? '重新让 AI 分析补全' : 'AI 分析补全档案'}
          </Button>
          {enriching && (
            <Button size="sm" variant="ghost" onClick={onBackground} className="h-8 text-[11px] text-primary">
              不等了，后台导入
            </Button>
          )}
        </div>
        <span className="flex items-center gap-1 text-[11px] leading-5 text-muted-foreground">
          {enriching ? '分析较慢可转后台，不影响导入' : '基于解析结果补全，不编造'}
          <InfoHint label="AI 补全范围">
            用已配置的大模型补全项目描述、术语、业务链路、运维手册与架构决策，只基于本次解析结果推断，不编造接口或命令。分析较慢时可点「后台导入」，关闭弹框后在右下角查看进度。
          </InfoHint>
        </span>
      </div>
    </>
  );
}

/** 新增项目：GitHub 地址导入 / 本地文件夹导入 / SVN 工作副本导入 / 手动填写 */
export function CreateProjectDialog({
  open,
  onOpenChange,
  initialMode = 'github',
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  initialMode?: Mode;
  onCreated: (projectCode: string) => void;
}) {
  const startImportTask = useImportTaskStore((s) => s.start);
  const updateImportTask = useImportTaskStore((s) => s.update);
  const finishImportTask = useImportTaskStore((s) => s.finish);
  const [mode, setMode] = useState<Mode>(initialMode);

  // 手动填写
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  // JSON 导入
  const [jsonText, setJsonText] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // GitHub / 本地导入
  const [ghInput, setGhInput] = useState('');
  const [ghToken, setGhToken] = useState('');
  const [ghLoading, setGhLoading] = useState(false);
  const [ghProgress, setGhProgress] = useState('');
  const [ghError, setGhError] = useState<string | null>(null);
  const [localLoading, setLocalLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  // SVN 地址导入
  const [svnUrl, setSvnUrl] = useState('');
  const [svnUser, setSvnUser] = useState('');
  const [svnPass, setSvnPass] = useState('');
  const [svnLoading, setSvnLoading] = useState(false);
  const [svnError, setSvnError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [enriching, setEnriching] = useState(false);
  const [enriched, setEnriched] = useState(false);
  const [envBusy, setEnvBusy] = useState(false);
  /** 正在把导入结果写入服务端数据库（防止重复点击） */
  const [saving, setSaving] = useState(false);
  const enrichAbortRef = useRef<AbortController | null>(null);
  const folderRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setForm(EMPTY_FORM);
      setCodeError(null);
      setNameError(null);
      setJsonText('');
      setJsonError(null);
      setGhInput('');
      setGhToken('');
      setGhError(null);
      setLocalError(null);
      setSvnUrl('');
      setSvnUser('');
      setSvnPass('');
      setSvnError(null);
      setPreview(null);
      setEnriching(false);
      setEnriched(false);
      setSaving(false);
      enrichAbortRef.current?.abort();
      enrichAbortRef.current = null;
    }
  }, [open, initialMode]);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function onCodeChange(v: string) {
    set('projectCode', v);
    if (!v.trim()) {
      setCodeError(null);
      return;
    }
    setCodeError(validateProjectCode(v));
  }

  /** 切换数据库环境：重新连接该环境读取真实表，更新预览中的表清单与当前环境 */
  async function pickDbEnv(env: ProjectDbEnv) {
    if (envBusy || !preview?.dbConfig) return;
    if (preview.dbConfig.activeEnv === env.name) return;
    setEnvBusy(true);
    try {
      const resp = await inspectDatabase(env);
      const note = resp.ok
        ? `已连接 ${env.name} 环境数据库 ${resp.dbName}（${resp.dbType}）读取 ${resp.tables.length} 张真实表`
        : `${env.name} 环境数据库连接失败（${resp.error || '连接失败'}）`;
      setPreview((prev) => {
        if (!prev?.dbConfig) return prev;
        const now = new Date().toISOString();
        const envs = (prev.dbConfig.envs ?? []).map((e) => (
          e.name === env.name
            ? { ...e, dbName: resp.ok ? resp.dbName : e.dbName, dbType: resp.ok ? resp.dbType : e.dbType, note, syncedAt: now }
            : e
        ));
        const tables = resp.ok && resp.tables.length > 0 ? dataTablesFromInspect(resp, prev.owner ?? '') : prev.dataTables;
        return {
          ...prev,
          dataTables: tables,
          dbNote: note,
          dbConfig: {
            ...prev.dbConfig,
            ...env,
            dbName: resp.ok ? resp.dbName : env.dbName,
            dbType: resp.ok ? resp.dbType : env.dbType,
            note,
            syncedAt: now,
            activeEnv: env.name,
            envs,
          },
        };
      });
      if (resp.ok) toast.success(note);
      else toast.error(note);
    } finally {
      setEnvBusy(false);
    }
  }

  /** 统一落库：创建项目 + 写入导入的全部档案 + 立即写入服务端数据库并等待结果 */
  async function persistImport(p: ImportPreview, background = false) {
    if (saving) return;
    const err = validateProjectCode(p.projectCode);
    if (err) {
      toast.error(err);
      return;
    }
    setSaving(true);
    let created: ReturnType<typeof createProject>;
    try {
      created = createProject({
        projectCode: p.projectCode,
        projectName: p.projectName,
        owner: p.owner,
        status: '使用中',
        description: p.description,
        techStack: p.techStack,
        modules: p.modules,
        setupSteps: p.setupSteps,
        glossary: p.glossary,
        dependencies: p.dependencies,
        accessEntry: p.accessEntry,
        adrs: p.adrs,
        architecture: p.architecture,
        chains: p.chains,
        frontendPages: p.frontendPages,
        codeEvidence: p.codeEvidence,
        dataTables: p.dataTables,
        dbConfig: p.dbConfig,
        sourceType: p.sourceType,
        sourceUrl: p.sourceUrl,
      });
      if (
        p.interfaces.length > 0 || p.changes.length > 0 || p.flows.length > 0 || p.runbooks.length > 0
      ) {
        saveUserArchive(created.projectCode, {
          interfaces: p.interfaces,
          changes: p.changes,
          flows: p.flows,
          runbooks: p.runbooks,
        });
      }
      invalidateKnowledgeIndex();

      // 前台"导入并打开"：直接跳转，不弹进度浮窗（避免跳转后又冒出"打开项目"按钮）
      // 后台导入：启动右下角任务浮窗，关闭弹框但不跳转
      if (background) startImportTask({ projectCode: created.projectCode, projectName: created.projectName });

      onOpenChange(false);
      if (!background) onCreated(created.projectCode);
      setSaving(false);

      // 异步任务链：写服务端 → 向量化；不 await，弹框关闭后继续
      void (async () => {
        try {
          const saved = await flushNow(['trace-user-projects', 'trace-user-archives']);
          if (!saved.ok) {
            // flushNow 内部已自动重试；这里明确告知用户数据在本机缓存
            finishImportTask(false, `数据已存本机，服务端同步失败：${saved.error ?? '未知原因'}；可在「系统维护 → 系统状态」手动同步`);
            return;
          }
          updateImportTask({ progress: 55, message: '服务端已保存，正在建立向量索引…' });

          if (resolveEmbeddingConfig()) {
            try {
              const r = await syncProjectRag(created.projectCode);
              updateImportTask({
                progress: 90,
                message: `向量索引已同步（${r.chunks} 个分块）`,
              });
            } catch {
              // 向量化失败不影响导入完成
              updateImportTask({ message: '向量索引暂未建立，稍后可在设置里手动同步' });
            }
          }
          finishImportTask(true, `接口 ${p.interfaces.length} · 页面 ${p.frontendPages.length} · 链路 ${p.flows.length} · 变更 ${p.changes.length}`);
        } catch (e) {
          finishImportTask(false, (e as Error).message || '后台同步失败');
        }
      })();
      return;
    } catch (e) {
      toast.error(`导入失败：${(e as Error).message || '未知错误'}`);
    } finally {
      setSaving(false);
    }
  }

  /** 调大模型分析解析结果并合并进预览（不编造，只补全可推断的档案） */
  async function enrichPreview(target?: ImportPreview, auto = false) {
    const base = target ?? preview;
    if (!base || enriching) return;
    const cfg = loadAgentConfig();
    if (!isAgentConfigured(cfg)) {
      if (!auto) toast.error('还没有配置大模型', {
        description: '请管理员先在「系统维护 → 智能体设置」中配置大模型，再回来点「AI 分析补全档案」。',
      });
      return;
    }
    setEnriching(true);
    const controller = new AbortController();
    enrichAbortRef.current = controller;
    try {
      const patch = await analyzeProjectWithAgent(cfg, base, controller.signal);
      setPreview((cur) => {
        if (!cur) return cur;
        return {
          ...cur,
          description: patch.description?.trim() ? patch.description.trim() : cur.description,
          glossary: mergeGlossary(cur.glossary, patch.glossary),
          dependencies: patch.dependencies && patch.dependencies.length > 0 ? patch.dependencies : cur.dependencies,
          setupSteps: patch.setupSteps && patch.setupSteps.length > 0 ? patch.setupSteps : cur.setupSteps,
          accessEntry: patch.accessEntry?.trim() ? patch.accessEntry.trim() : cur.accessEntry,
          architecture: patch.architecture?.trim() ? patch.architecture.trim() : cur.architecture,
          adrs: patch.adrs && patch.adrs.length > 0 ? patch.adrs : cur.adrs,
          flows: mergeFlows(cur.flows, patch.flows),
          runbooks: patch.runbooks && patch.runbooks.length > 0 ? patch.runbooks : cur.runbooks,
        };
      });
      setEnriched(true);
      toast.success('AI 已分析并补全档案', {
        description: `术语 ${patch.glossary?.length ?? 0} 条 · 业务链路 ${patch.flows?.length ?? 0} 条 · 运维手册 ${patch.runbooks?.length ?? 0} 篇 · 架构决策 ${patch.adrs?.length ?? 0} 条`,
      });
    } catch (e) {
      const err = e as Error;
      if (err.name !== 'AbortError') {
        // AI 补全只是锦上添花，失败不应阻塞导入；提示简化，避免把模型原始报错甩给用户
        toast.warning('AI 补全未完成，不影响导入', {
          description: '可直接导入解析结果，或稍后重试 AI 补全。若反复失败请检查「系统维护 → 智能体设置」的模型配置。',
        });
      }
    } finally {
      enrichAbortRef.current = null;
      setEnriching(false);
    }
  }

  async function submitCreate() {
    if (saving) return;
    const codeErr = validateProjectCode(form.projectCode);
    const nameErr = form.projectName.trim() ? null : '项目名称不能为空';
    setCodeError(codeErr);
    setNameError(nameErr);
    if (codeErr || nameErr) return;

    const input: CreateProjectInput = {
      projectCode: form.projectCode.trim(),
      projectName: form.projectName.trim(),
      owner: form.owner.trim(),
      status: form.status,
      description: form.description.trim(),
      techStack: splitTags(form.techStack),
      modules: splitPairs(form.modules).map(([name, desc]) => ({ name, desc, owner: '' })),
      glossary: splitPairs(form.glossary).map(([term, meaning]) => ({ term, meaning })),
      setupSteps: splitList(form.setupSteps),
      dependencies: splitList(form.dependencies),
      accessEntry: form.accessEntry.trim(),
    };
    setSaving(true);
    try {
      const p = createProject(input);
      const saved = await flushNow(['trace-user-projects']);
      toast.success(`已创建项目：${p.projectName}`, {
        description: saved.ok
          ? '已保存到服务端数据库，已生成通用 8 步导读，后续可在各页面补充档案'
          : `已存本机缓存，服务端数据库待同步（${saved.error ?? '服务端不可用'}）`,
      });
      onOpenChange(false);
      onCreated(p.projectCode);
    } finally {
      setSaving(false);
    }
  }

  async function submitImport() {
    if (saving) return;
    setJsonError(null);
    const text = jsonText.trim();
    if (!text) {
      setJsonError('请粘贴 JSON 内容，或选择一个 .json 文件');
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      setJsonError(`JSON 解析失败：${(e as Error).message}`);
      return;
    }
    setSaving(true);
    try {
      const p = importProject(parsed);
      const saved = await flushNow(['trace-user-projects']);
      toast.success(`已导入项目：${p.projectName}`, {
        description: saved.ok ? '已保存到服务端数据库' : `已存本机缓存，服务端数据库待同步（${saved.error ?? '服务端不可用'}）`,
      });
      onOpenChange(false);
      onCreated(p.projectCode);
    } catch (e) {
      setJsonError((e as Error).message || '导入失败');
    } finally {
      setSaving(false);
    }
  }

  function pickJsonFile(file: File | undefined) {
    if (!file) return;
    if (!/\.json$/i.test(file.name)) {
      setJsonError('只支持 .json 文件');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setJsonText(String(reader.result ?? ''));
      setJsonError(null);
    };
    reader.onerror = () => setJsonError('读取文件失败');
    reader.readAsText(file, 'utf-8');
  }

  async function analyzeGithub() {
    setGhError(null);
    setPreview(null);
    setEnriched(false);
    if (!ghInput.trim()) {
      setGhError('请输入 GitHub 仓库地址，如 https://github.com/owner/repo');
      return;
    }
    setGhLoading(true);
    setGhProgress('正在读取仓库信息…');
    try {
      const r = await importFromGitHub(ghInput, ghToken, setGhProgress);
      setPreview(r);
      void enrichPreview(r, true); // 解析后自动AI分析，结果在预览卡片里供用户确认
    } catch (e) {
      setGhError((e as Error).message || '解析失败');
    } finally {
      setGhLoading(false);
      setGhProgress('');
    }
  }

  /** SVN地址导入：后端checkout后，前端复用本地源码扫描逻辑解析 */
  async function analyzeSvnUrl() {
    setSvnError(null);
    setPreview(null);
    setEnriched(false);
    if (!svnUrl.trim()) {
      setSvnError('请输入 SVN 仓库地址，如 svn://host/project 或 https://host/svn/project');
      return;
    }
    setSvnLoading(true);
    try {
      const resp = await apiRequest<{ sessionId: string; paths: string[]; fileCount: number }>(
        '/api/v1/svn/checkout',
        { method: 'POST', body: JSON.stringify({ url: svnUrl.trim(), username: svnUser, password: svnPass }) },
        { timeoutMs: 180000 },
      );
      const paths = resp.paths ?? [];
      if (paths.length === 0) throw new Error('仓库中没有可解析的源码文件');
      const readFile = async (rel: string) => {
        try {
          const content = await apiRequest<string>(
            `/api/v1/svn/file?sessionId=${encodeURIComponent(resp.sessionId)}&path=${encodeURIComponent(rel)}`,
            {},
          );
          return content ?? '';
        } catch {
          return '';
        }
      };
      const repoName = svnUrl.trim().replace(/\/+$/, '').split('/').pop() || 'svn-project';
      const result = await analyzeSource(paths, readFile, {
        rootName: repoName,
        sourceType: 'svn',
        sourceUrl: svnUrl.trim(),
        projectName: repoName,
        owner: svnUser.trim() || undefined,
        limits: { controllers: 60, dtos: 300, frontend: 400, codeFiles: 200 },
      });
      setPreview(result);
      void enrichPreview(result, true); // 解析后自动AI分析
      // 解析完成后清理后端临时工作副本（失败不影响导入）
      void apiRequest(`/api/v1/svn/session/${encodeURIComponent(resp.sessionId)}`, { method: 'DELETE' }).catch(() => {});
    } catch (e) {
      setSvnError((e as Error).message || 'SVN 地址解析失败');
    } finally {
      setSvnLoading(false);
    }
  }

  async function pickLocalFolder(files: FileList | null | undefined) {
    setLocalError(null);
    setPreview(null);
    setEnriched(false);
    if (!files || files.length === 0) return;
    setLocalLoading(true);
    try {
      const r = await scanLocalFolder(files);
      setPreview(r);
      void enrichPreview(r, true); // 解析后自动AI分析，结果在预览卡片里供用户确认
    } catch (e) {
      setLocalError((e as Error).message || '扫描失败');
    } finally {
      setLocalLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] w-[94vw] max-w-2xl flex-col gap-0 overflow-hidden rounded-2xl p-0">
        <DialogHeader className="shrink-0 border-b p-5 pb-4">
          <DialogTitle className="flex items-center gap-1.5 text-base">
            新增项目
            <InfoHint label="新增项目说明">
              推荐导入已有代码（GitHub 地址 / 本地文件夹 / SVN），系统自动识别技术栈、模块、接口、前端页面与 API 调用并关联前后端；解析后自动让 AI 补全描述、术语、业务链路与运维手册，确认后再导入。也可手动填写。
            </InfoHint>
          </DialogTitle>
          <DialogDescription className="text-xs leading-5 text-muted-foreground">
            导入代码或手动填写，解析后可让 AI 补全档案
          </DialogDescription>
          <div className="mt-3 grid grid-cols-2 gap-1 rounded-md bg-muted p-1 sm:grid-cols-4">
            {MODES.map((m) => {
              const Icon = m.icon;
              return (
                <button
                  key={m.key}
                  onClick={() => {
                    setMode(m.key);
                    setPreview(null);
                    setEnriched(false);
                    setGhError(null);
                    setLocalError(null);
                  }}
                  className={cn(
                    'flex items-center justify-center gap-1.5 rounded-sm px-2 py-1.5 text-xs font-medium transition-colors',
                    mode === m.key ? 'bg-card text-foreground shadow-soft' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icon className="h-3.5 w-3.5" /> {m.label}
                </button>
              );
            })}
          </div>
        </DialogHeader>

        {/* 内容区独立滚动，标题栏与右上角关闭按钮固定不动 */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {mode === 'github' && (
          <div className="space-y-4 p-5">
            <div>
              <label className="mb-1.5 block text-xs font-medium">GitHub 仓库地址</label>
              <div className="flex gap-2">
                <Input
                  name="trace-gh-repo-url"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  value={ghInput}
                  onChange={(e) => setGhInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      analyzeGithub();
                    }
                  }}
                  placeholder="https://github.com/owner/repo 或 owner/repo"
                  className="font-mono text-xs"
                />
                <Button onClick={analyzeGithub} disabled={ghLoading} className="shrink-0 min-w-[92px]">
                  {ghLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Github className="h-4 w-4" />}
                  {ghLoading ? '解析中' : '解析仓库'}
                </Button>
              </div>
              {ghLoading && ghProgress && (
                <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-primary">
                  <Loader2 className="h-3 w-3 animate-spin" /> {ghProgress}
                </p>
              )}
              <p className="mt-1.5 flex items-center gap-1 text-[11px] leading-5 text-muted-foreground">
                公开仓库无需登录即可解析
                <InfoHint label="解析范围说明">
                  自动读取仓库信息、文件树、README、后端 Controller/DTO、前端页面/路由/API 调用与提交记录。填 Token 拉全量上限 5000 条，未填上限 1200 条以避开匿名限流；最近 10 条提交拉取逐行 diff 用于代码对比。
                </InfoHint>
              </p>
            </div>

            <div>
              <label className="mb-1.5 flex items-center gap-1 text-xs font-medium">
                GitHub Token <span className="font-normal text-muted-foreground">（选填）</span>
                <InfoHint label="Token 说明">
                  私有仓库或触发限流时填写 Personal Access Token。Token 只用于本次解析请求，不会保存到本机或上传到本项目服务器。
                </InfoHint>
              </label>
              <Input
                type="password"
                name="trace-gh-access-token"
                autoComplete="new-password"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                value={ghToken}
                onChange={(e) => setGhToken(e.target.value)}
                placeholder="选填：需要时粘贴 Personal Access Token"
                className="h-9 font-mono text-xs"
              />
            </div>

            {ghError && (
              <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs leading-relaxed text-destructive">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="whitespace-pre-wrap">{ghError}</span>
              </div>
            )}

            {preview && (
              <ImportPreviewPanel
                preview={preview}
                enriching={enriching}
                enriched={enriched}
                onEnrich={() => void enrichPreview()}
                onBackground={() => preview && void persistImport(preview, true)}
                onPickEnv={(env) => void pickDbEnv(env)}
                envBusy={envBusy}
              />
            )}

            <div className="flex items-center justify-end gap-2 border-t pt-4">
              <Button variant="outline" onClick={() => onOpenChange(false)}>取消</Button>
              <Button variant="outline" disabled={!preview || saving} onClick={() => preview && void persistImport(preview, true)} title="后台导入，完成后提示">
                后台导入
              </Button>
              <Button disabled={!preview || saving} onClick={() => preview && void persistImport(preview)}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                {saving ? '保存到数据库…' : '导入并打开'}
              </Button>
            </div>
          </div>
        )}

        {mode === 'local' && (
          <div className="space-y-4 p-5">
            <div className="rounded-xl border border-dashed bg-muted/20 p-5 text-center">
              <FolderOpen className="mx-auto h-8 w-8 text-primary" />
              <div className="mt-2 text-sm font-medium">选择本地项目文件夹</div>
              <p className="mx-auto mt-1 flex items-center justify-center gap-1 text-[11px] leading-5 text-muted-foreground">
                浏览器本地扫描，代码不上传
                <InfoHint label="本地扫描说明">
                  自动识别技术栈、模块、README 启动步骤、后端 Controller/DTO 字段、前端页面/路由/API 调用并关联前后端；读取 .git / .svn 元数据同步提交历史。忽略 node_modules / .git / target / dist 等目录。
                </InfoHint>
              </p>
              <Button variant="outline" className="mt-3" disabled={localLoading} onClick={() => folderRef.current?.click()}>
                {localLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderOpen className="h-4 w-4" />}
                {localLoading ? '扫描中…' : '选择项目文件夹'}
              </Button>
              <input
                ref={folderRef}
                type="file"
                multiple
                className="hidden"
                {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
                onChange={(e) => {
                  pickLocalFolder(e.target.files);
                  e.target.value = '';
                }}
              />
            </div>

            {localError && (
              <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs leading-relaxed text-destructive">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="whitespace-pre-wrap">{localError}</span>
              </div>
            )}

            {preview && (
              <ImportPreviewPanel
                preview={preview}
                enriching={enriching}
                enriched={enriched}
                onEnrich={() => void enrichPreview()}
                onBackground={() => preview && void persistImport(preview, true)}
                onPickEnv={(env) => void pickDbEnv(env)}
                envBusy={envBusy}
              />
            )}

            <div className="flex items-center justify-end gap-2 border-t pt-4">
              <Button variant="outline" onClick={() => onOpenChange(false)}>取消</Button>
              <Button variant="outline" disabled={!preview || saving} onClick={() => preview && void persistImport(preview, true)} title="后台导入，完成后提示">
                后台导入
              </Button>
              <Button disabled={!preview || saving} onClick={() => preview && void persistImport(preview)}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                {saving ? '保存到数据库…' : '导入并打开'}
              </Button>
            </div>
          </div>
        )}

        {mode === 'svn-url' && (
          <div className="space-y-4 p-5">
            <div>
              <label className="mb-1.5 block text-xs font-medium">SVN 仓库地址</label>
              <div className="flex gap-2">
                <Input
                  name="trace-svn-repo-url"
                  autoComplete="off"
                  spellCheck={false}
                  value={svnUrl}
                  onChange={(e) => setSvnUrl(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void analyzeSvnUrl(); } }}
                  placeholder="svn://host/project 或 https://host/svn/project"
                  className="font-mono text-xs"
                />
                <Button onClick={() => void analyzeSvnUrl()} disabled={svnLoading} className="shrink-0 min-w-[92px]">
                  {svnLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <GitBranch className="h-4 w-4" />}
                  {svnLoading ? '拉取中' : '拉取仓库'}
                </Button>
              </div>
              <p className="mt-1.5 text-[11px] leading-5 text-muted-foreground">
                后端执行 svn checkout 拉取源码并解析技术栈、接口、前端路由与变更历史；临时工作副本解析后自动清理。
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium">用户名（选填）</label>
                <Input name="trace-svn-user" autoComplete="off" value={svnUser} onChange={(e) => setSvnUser(e.target.value)} placeholder="私有仓库需要" className="font-mono text-xs" />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium">密码（选填）</label>
                <Input type="password" name="trace-svn-pass" autoComplete="new-password" value={svnPass} onChange={(e) => setSvnPass(e.target.value)} placeholder="私有仓库需要" className="font-mono text-xs" />
              </div>
            </div>
            {svnError && (
              <p className="rounded-md border border-destructive/30 bg-destructive/5 p-2.5 text-xs text-destructive">{svnError}</p>
            )}
          </div>
        )}

        {mode === 'svn' && (
          <div className="space-y-4 p-5">
            <div className="rounded-xl border border-dashed bg-muted/20 p-5 text-center">
              <GitBranch className="mx-auto h-8 w-8 text-primary" />
              <div className="mt-2 text-sm font-medium">选择本地 SVN 工作副本</div>
              <p className="mx-auto mt-1 flex flex-wrap items-center justify-center gap-x-1 gap-y-0.5 text-[11px] leading-5 text-muted-foreground">
                浏览器本地扫描，代码不上传
                <InfoHint label="SVN 工作副本说明">
                  选择已 svn checkout 的工作副本根目录。自动识别技术栈、接口、前端路由与 API 调用，并从 <code className="font-mono">.svn/wc.db</code> 同步提交历史。SVN 工作副本不含上一版本正文，逐行 diff 需在仓库执行 svn diff 后粘贴。
                </InfoHint>
              </p>
              <Button variant="outline" className="mt-3" disabled={localLoading} onClick={() => folderRef.current?.click()}>
                {localLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <GitBranch className="h-4 w-4" />}
                {localLoading ? '扫描中…' : '选择 SVN 工作副本'}
              </Button>
              <input
                ref={folderRef}
                type="file"
                multiple
                className="hidden"
                {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
                onChange={(e) => {
                  pickLocalFolder(e.target.files);
                  e.target.value = '';
                }}
              />
            </div>

            {localError && (
              <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs leading-relaxed text-destructive">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="whitespace-pre-wrap">{localError}</span>
              </div>
            )}

            {preview && (
              <ImportPreviewPanel
                preview={preview}
                enriching={enriching}
                enriched={enriched}
                onEnrich={() => void enrichPreview()}
                onBackground={() => preview && void persistImport(preview, true)}
                onPickEnv={(env) => void pickDbEnv(env)}
                envBusy={envBusy}
              />
            )}

            <div className="flex items-center justify-end gap-2 border-t pt-4">
              <Button variant="outline" onClick={() => onOpenChange(false)}>取消</Button>
              <Button variant="outline" disabled={!preview || saving} onClick={() => preview && void persistImport(preview, true)} title="后台导入，完成后提示">
                后台导入
              </Button>
              <Button disabled={!preview || saving} onClick={() => preview && void persistImport(preview)}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                {saving ? '保存到数据库…' : '导入并打开'}
              </Button>
            </div>
          </div>
        )}

        {mode === 'create' && (
          <div className="space-y-4 p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium">
                  项目编码 <span className="text-destructive">*</span>
                </label>
                <Input
                  value={form.projectCode}
                  onChange={(e) => onCodeChange(e.target.value)}
                  placeholder="如 water-kb-rag"
                  className={cn(codeError && 'border-destructive focus-visible:ring-destructive')}
                />
                {codeError ? (
                  <p className="mt-1 flex items-start gap-1 text-[11px] text-destructive">
                    <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" /> {codeError}
                  </p>
                ) : (
                  <p className="mt-1 text-[11px] text-muted-foreground">小写字母、数字、短横线，2-40 位；用于页面地址</p>
                )}
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium">
                  项目名称 <span className="text-destructive">*</span>
                </label>
                <Input
                  value={form.projectName}
                  onChange={(e) => {
                    set('projectName', e.target.value);
                    if (nameError && e.target.value.trim()) setNameError(null);
                  }}
                  placeholder="如 水利知识库智能问答系统"
                  className={cn(nameError && 'border-destructive focus-visible:ring-destructive')}
                />
                {nameError && (
                  <p className="mt-1 flex items-start gap-1 text-[11px] text-destructive">
                    <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" /> {nameError}
                  </p>
                )}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium">负责人</label>
                <Input value={form.owner} onChange={(e) => set('owner', e.target.value)} placeholder="如 廖工" />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium">项目状态</label>
                <select
                  value={form.status}
                  onChange={(e) => set('status', e.target.value as ArchiveStatus)}
                  className="flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
                >
                  <option value="使用中">使用中</option>
                  <option value="待下线">待下线</option>
                  <option value="废弃">废弃</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium">项目一句话描述</label>
              <textarea
                value={form.description}
                onChange={(e) => set('description', e.target.value)}
                rows={2}
                placeholder="这个项目解决什么问题、服务谁"
                className={TEXTAREA_CLS}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium">技术栈</label>
              <Input
                value={form.techStack}
                onChange={(e) => set('techStack', e.target.value)}
                placeholder="用逗号分隔，如 Spring Boot, MySQL, Redis, React"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium">
                  模块 <span className="font-normal text-muted-foreground">（每行一个：模块名 | 说明）</span>
                </label>
                <textarea
                  value={form.modules}
                  onChange={(e) => set('modules', e.target.value)}
                  rows={3}
                  placeholder={'order-api | 订单对外接口\norder-job | 超时关单定时任务'}
                  className={TEXTAREA_CLS}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium">
                  术语 <span className="font-normal text-muted-foreground">（每行一个：术语 | 含义）</span>
                </label>
                <textarea
                  value={form.glossary}
                  onChange={(e) => set('glossary', e.target.value)}
                  rows={3}
                  placeholder={'履约单 | 支付成功后生成的执行单据'}
                  className={TEXTAREA_CLS}
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium">
                  本地启动步骤 <span className="font-normal text-muted-foreground">（每行一步）</span>
                </label>
                <textarea
                  value={form.setupSteps}
                  onChange={(e) => set('setupSteps', e.target.value)}
                  rows={3}
                  placeholder={'安装 JDK 17\n执行 schema.sql 初始化库表\n启动 Application'}
                  className={TEXTAREA_CLS}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium">
                  依赖与账号 <span className="font-normal text-muted-foreground">（每行一项）</span>
                </label>
                <textarea
                  value={form.dependencies}
                  onChange={(e) => set('dependencies', e.target.value)}
                  rows={3}
                  placeholder={'MySQL 8.0\nRedis 7\n测试账号 test / test123'}
                  className={TEXTAREA_CLS}
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium">访问入口</label>
              <Input
                value={form.accessEntry}
                onChange={(e) => set('accessEntry', e.target.value)}
                placeholder="如 http://localhost:8081"
              />
            </div>

            <div className="flex items-center justify-end gap-2 border-t pt-4">
              <Button variant="outline" onClick={() => onOpenChange(false)}>取消</Button>
              <Button onClick={() => void submitCreate()} disabled={saving}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                {saving ? '保存到数据库…' : '创建项目'}
              </Button>
            </div>
          </div>
        )}

        {mode === 'import' && (
          <div className="space-y-4 p-5">
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                <Upload className="h-3.5 w-3.5" /> 选择 .json 文件
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setJsonText(SAMPLE_JSON);
                  setJsonError(null);
                }}
              >
                填入示例模板
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  pickJsonFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <span className="text-[11px] text-muted-foreground">
                必填 projectCode、projectName，其余字段可省略
              </span>
            </div>

            <textarea
              value={jsonText}
              onChange={(e) => {
                setJsonText(e.target.value);
                if (jsonError) setJsonError(null);
              }}
              rows={14}
              spellCheck={false}
              placeholder="把项目档案 JSON 粘贴到这里…"
              className={cn(TEXTAREA_CLS, 'font-mono text-xs leading-relaxed')}
            />

            {jsonError && (
              <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs leading-relaxed text-destructive">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="whitespace-pre-wrap">{jsonError}</span>
              </div>
            )}

            <div className="rounded-md border bg-muted/30 p-3 text-[11px] leading-relaxed text-muted-foreground">
              支持的字段：projectCode、projectName、description、owner、status、techStack、modules（name/desc/owner）、
              glossary（term/meaning）、setupSteps、dependencies、accessEntry、adrs（code/title/decision/reason）、chains。
            </div>

            <div className="flex items-center justify-end gap-2 border-t pt-4">
              <Button variant="outline" onClick={() => onOpenChange(false)}>取消</Button>
              <Button onClick={submitImport} disabled={saving}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} 导入并打开
              </Button>
            </div>
          </div>
        )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
