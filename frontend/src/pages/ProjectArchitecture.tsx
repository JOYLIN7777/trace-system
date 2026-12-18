import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowRight, ChevronDown, ChevronUp, Database, Boxes, GitBranch, Globe, Code2, MonitorSmartphone, RefreshCw, Loader2, Server } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { WikiPage, WikiSection, WikiEmpty } from '@/components/wiki/WikiPage';
import { getProjectScope } from '@/lib/project';
import { openInterfaceDialog } from '@/lib/interfaceDialog';
import { updateProject } from '@/lib/projectStore';
import { dataTablesFromInspect, inspectDatabase, maskDbUrl } from '@/lib/dbInspect';
import { isAdmin } from '@/lib/auth';
import { flushNow } from '@/lib/sync';
import { cn } from '@/lib/utils';
import type { DataTableArchive, TableFieldArchive } from '@/types';

/** 系统架构：核心链路 + 技术分层 + 架构决策 + 前端页面 + 模块地图 + 数据表，用右侧目录快速跳转 */
export default function ProjectArchitecture() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [refreshTick, setRefreshTick] = useState(0);
  const scope = useMemo(() => getProjectScope(code), [code, refreshTick]);
  /** 从助手/链接带 ?open=ADR-004 或 ?open=PAGE-%2Fxxx 进入时，滚动定位并短暂高亮对应条目 */
  const open = searchParams.get('open') ?? '';
  const [focusId, setFocusId] = useState<string | null>(null);
  // 从数据库同步数据表弹框
  const [dbOpen, setDbOpen] = useState(false);
  const [dbUrl, setDbUrl] = useState('');
  const [dbUser, setDbUser] = useState('');
  const [dbPass, setDbPass] = useState('');
  const [dbSchema, setDbSchema] = useState('');
  const [dbBusy, setDbBusy] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  // 数据表字段详情 / 人工登记弹框
  const [tableOpen, setTableOpen] = useState(false);
  const [editingTable, setEditingTable] = useState<DataTableArchive | null>(null);
  const [tableDraft, setTableDraft] = useState({ name: '', desc: '', module: '', owner: '', fields: '' as string });
  const [tableBusy, setTableBusy] = useState(false);
  // 架构图三层默认只展示前若干个，点「展开全部」后展示完整清单
  const [showAllPages, setShowAllPages] = useState(false);
  const [showAllModules, setShowAllModules] = useState(false);
  const [moduleDialog, setModuleDialog] = useState<string | null>(null);
  const [showAllTables, setShowAllTables] = useState(false);
  const PAGE_PREVIEW = 12;
  const MODULE_PREVIEW = 12;
  const TABLE_PREVIEW = 16;

  /** 高亮并滚动到架构图下方的对应条目（页面卡片） */
  function focusPage(idx: number) {
    const id = `page-${idx}`;
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setFocusId(id);
    window.setTimeout(() => setFocusId((cur) => (cur === id ? null : cur)), 2800);
  }

  useEffect(() => {
    if (!open || !scope) return;
    let targetId = '';
    if (open.startsWith('ADR-')) {
      targetId = `adr-${open}`;
    } else if (open.startsWith('PAGE-')) {
      let p = open.slice(5);
      try {
        p = decodeURIComponent(p);
      } catch {
        // 已是解码后的路径，忽略
      }
      const idx = (scope.project.frontendPages ?? []).findIndex((pg) => pg.path === p);
      if (idx >= 0) targetId = `page-${idx}`;
    } else if (open.startsWith('TABLE-')) {
      let tn = open.slice(6);
      try {
        tn = decodeURIComponent(tn);
      } catch {
        // 已是解码后的表名，忽略
      }
      if (scope.tables.some((t) => t.name === tn)) targetId = `table-${tn}`;
    }
    if (!targetId) return;
    const timer = window.setTimeout(() => {
      const el = document.getElementById(targetId);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setFocusId(targetId);
      window.setTimeout(() => setFocusId((cur) => (cur === targetId ? null : cur)), 2800);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [open, scope, code]);

  if (!scope || !code) {
    return (
      <Card className="flex flex-col items-center justify-center gap-3 p-12 text-center">
        <div className="text-base font-semibold">项目不存在或已下线</div>
        <button onClick={() => navigate('/')} className="text-sm text-primary hover:underline">返回项目列表</button>
      </Card>
    );
  }

  const { project, interfaces, tables } = scope;
  const base = `/projects/${code}`;

  /** 打开表详情：已有表可看字段，管理员还能改；空列表时管理员可新增 */
  function openTable(t?: DataTableArchive) {
    if (!isAdmin() && !t) return;
    setEditingTable(t ?? null);
    setTableDraft({
      name: t?.name ?? '',
      desc: t?.desc ?? '',
      module: t?.module ?? '',
      owner: t?.owner ?? project.owner ?? '',
      fields: (t?.fields ?? []).map((f) => `${f.name}|${f.type}|${f.desc ?? ''}`).join('\n'),
    });
    setTableOpen(true);
  }

  /** 保存人工登记的表（仅管理员），同步到服务端数据库 */
  async function saveTable() {
    const name = tableDraft.name.trim();
    if (!name) { toast.error('请填写表名'); return; }
    if (!isAdmin()) { toast.error('只有管理员可以编辑数据表'); return; }
    const fields: TableFieldArchive[] = tableDraft.fields
      .split('\n').map((line) => line.trim()).filter(Boolean)
      .map((line) => {
        const [n, t, ...rest] = line.split('|').map((x) => x.trim());
        return { name: n, type: t || '', desc: rest.join('|') };
      })
      .filter((f) => !!f.name);
    const item: DataTableArchive = {
      name,
      desc: tableDraft.desc.trim(),
      module: tableDraft.module.trim(),
      owner: tableDraft.owner.trim(),
      source: 'manual',
      columns: fields.length || undefined,
      fields,
    };
    const next = editingTable
      ? tables.map((t) => (t.name === editingTable.name ? item : t))
      : [...tables, item];
    setTableBusy(true);
    try {
      updateProject(code!, { dataTables: next });
      setRefreshTick((v) => v + 1);
      await flushNow(['trace-user-projects']);
      toast.success('数据表已保存到服务端数据库');
      setTableOpen(false);
    } catch {
      toast.error('已存本机，服务端同步稍后自动重试');
    } finally {
      setTableBusy(false);
    }
  }
  const chains = project.chains ?? [];
  const modules = project.modules ?? [];
  const adrs = project.adrs ?? [];
  const frontendPages = project.frontendPages ?? [];
  const codeEvidence = project.codeEvidence ?? [];

  /** 架构图数据：前端页面 → API 调用 → 后端接口（按模块）→ 数据表 */
  const apiCallCount = frontendPages.reduce((n, p) => n + p.apis.length, 0);
  const linkedCallCount = frontendPages.reduce((n, p) => n + p.apis.filter((a) => a.interfaceId).length, 0);
  const moduleGroups = (() => {
    const map = new Map<string, number>();
    for (const a of interfaces) {
      const key = a.module || '未分组';
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  })();
  const codeTopics = (() => {
    const map = new Map<string, number>();
    for (const e of codeEvidence) map.set(e.topic, (map.get(e.topic) ?? 0) + 1);
    return Array.from(map.entries());
  })();
  const hasDiagram = frontendPages.length > 0 || interfaces.length > 0 || tables.length > 0;

  /** 技术分层：全部来自项目自身档案 */
  const deps = project.dependencies ?? [];
  const layers: Array<{ label: string; value: string }> = [
    { label: '技术栈', value: project.techStack.length > 0 ? project.techStack.join(' · ') : '未填写' },
    { label: '外部依赖', value: deps.length > 0 ? deps.join(' · ') : '未填写' },
    { label: '访问入口', value: project.accessEntry || '未填写' },
  ];

  const toc = [
    { id: 'diagram', label: '架构图' },
    { id: 'chains', label: '核心链路' },
    { id: 'layers', label: '技术分层' },
    { id: 'adrs', label: '架构决策' },
    { id: 'frontend', label: '前端页面' },
    { id: 'modules', label: '模块地图' },
    { id: 'tables', label: '数据表' },
    { id: 'code', label: '源码线索' },
  ];

  const dbConfig = project.dbConfig;

  /** 打开「从数据库同步」弹框：默认带入导入时解析到的数据源配置 */
  const openDbSync = () => {
    setDbUrl(dbConfig?.url ?? '');
    setDbUser(dbConfig?.username ?? '');
    setDbPass(dbConfig?.password ?? '');
    setDbSchema(dbConfig?.schema ?? '');
    setDbError(null);
    setDbOpen(true);
  };

  /** 连接代码数据库读取真实表清单，并写回项目档案 */
  const runDbSync = async () => {
    const url = dbUrl.trim();
    if (!url) {
      setDbError('请填写 JDBC 连接串（如 jdbc:postgresql://localhost:5432/waterkb 或 jdbc:mysql://localhost:3306/db）');
      return;
    }
    if (!/^jdbc:(postgresql|mysql):/i.test(url)) {
      setDbError('仅支持 jdbc:postgresql: 或 jdbc:mysql: 开头的连接串');
      return;
    }
    setDbBusy(true);
    setDbError(null);
    const resp = await inspectDatabase({
      url,
      username: dbUser.trim(),
      password: dbPass,
      schema: dbSchema.trim() || undefined,
    });
    setDbBusy(false);
    if (!resp.ok) {
      setDbError(resp.error || '连接数据库失败');
      return;
    }
    if (resp.tables.length === 0) {
      setDbError(`已连接数据库 ${resp.dbName || ''}，但未读取到任何表（请确认库名或 schema 是否正确）`);
      return;
    }
    const oldByName = new Map(tables.map((t) => [t.name, t]));
    const merged = dataTablesFromInspect(resp, project.owner).map((t) => {
      const old = oldByName.get(t.name);
      if (!old) return t;
      const newDescIsGeneric = !t.desc || t.desc.startsWith('数据库表（');
      return {
        ...t,
        desc: newDescIsGeneric && old.desc ? old.desc : t.desc,
        module: old.module || t.module,
        owner: old.owner || t.owner,
      };
    });
    const note = `已连接代码数据库 ${resp.dbName}（${resp.dbType}）读取 ${merged.length} 张真实表`;
    const saved = updateProject(code, {
      dataTables: merged,
      dbConfig: {
        url,
        username: dbUser.trim(),
        password: dbPass,
        schema: dbSchema.trim() || undefined,
        sourceFile: dbConfig?.sourceFile,
        dbName: resp.dbName,
        dbType: resp.dbType,
        note,
        syncedAt: new Date().toISOString(),
      },
    });
    if (!saved) {
      setDbError('保存失败：项目不存在或已下线');
      return;
    }
    setRefreshTick((n) => n + 1);
    setDbOpen(false);
    toast.success(note);
  };

  return (
    <>
    <WikiPage
      eyebrow="架构"
      title="系统架构"
      lead="先看核心链路怎么跑，再看技术分层、架构决策、前端页面、模块分工和数据表归属。每一块都能顺着链接点到具体的接口档案。"
      meta={
        <>
          <span>{chains.length} 条核心链路</span>
          <span>{adrs.length} 条架构决策</span>
          <span>{frontendPages.length} 个前端页面</span>
          <span>{modules.length} 个模块</span>
          <span>{tables.length} 张数据表</span>
          <span>{codeEvidence.length} 条源码线索</span>
        </>
      }
      toc={toc}
    >
      {/* 架构图：前端页面 → API 调用 → 后端接口（按模块）→ 数据表 */}
      <WikiSection id="diagram" title="架构图" hint="由前端页面、接口档案、模块与数据表自动生成，点模块可直达接口档案">
        {!hasDiagram ? (
          <WikiEmpty
            title="还没有足够的数据生成架构图"
            hint="导入包含前端与后端源码的项目后，会自动解析前端页面、接口与数据表并绘制这张分层调用图。"
          />
        ) : (
          <div className="rounded-2xl border bg-gradient-to-b from-muted/30 to-card p-4 sm:p-5">
            {/* 第一层：前端页面 */}
            <div className="rounded-xl border border-teal-500/25 bg-teal-500/[0.04] p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-500/10 text-teal-700">
                  <MonitorSmartphone className="h-3.5 w-3.5" />
                </span>
                <h3 className="text-[14px] font-semibold">前端页面</h3>
                <span className="text-[11px] text-muted-foreground">{frontendPages.length} 个路由页面</span>
              </div>
              {frontendPages.length === 0 ? (
                <p className="mt-2.5 text-[12px] text-muted-foreground">未解析到前端页面（可能为纯后端项目）</p>
              ) : (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {frontendPages.slice(0, showAllPages ? frontendPages.length : PAGE_PREVIEW).map((pg, idx) => (
                    <button
                      key={pg.path}
                      type="button"
                      title={`${pg.path} · ${pg.sourceFile} · 点击定位到页面清单`}
                      onClick={() => focusPage(idx)}
                      className="inline-flex items-center gap-1 rounded-lg border bg-card px-2 py-1 text-[12px] transition-colors hover:border-primary/40 hover:bg-primary/5"
                    >
                      <span className="font-medium">{pg.name}</span>
                      <span className="font-mono text-[10px] text-muted-foreground">{pg.apis.length} API</span>
                    </button>
                  ))}
                  {frontendPages.length > PAGE_PREVIEW && (
                    <button
                      type="button"
                      onClick={() => setShowAllPages((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-lg border border-dashed px-2 py-1 text-[11px] font-medium text-primary transition-colors hover:bg-primary/5"
                    >
                      {showAllPages ? (
                        <><ChevronUp className="h-3 w-3" /> 收起</>
                      ) : (
                        <><ChevronDown className="h-3 w-3" /> 展开其余 {frontendPages.length - PAGE_PREVIEW} 个页面</>
                      )}
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* 连接：API 调用 */}
            <div className="flex flex-col items-center py-1.5">
              <div className="h-4 w-px bg-border" />
              <div className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-[11px] font-medium text-muted-foreground">
                <ArrowDown className="h-3 w-3 text-primary" />
                API 调用 {apiCallCount} 处
                {apiCallCount > 0 && <span className="text-muted-foreground/70">· 已关联后端接口 {linkedCallCount} 处</span>}
              </div>
              <div className="h-4 w-px bg-border" />
            </div>

            {/* 第二层：后端接口（按模块） */}
            <div className="rounded-xl border border-sky-500/25 bg-sky-500/[0.04] p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/10 text-sky-700">
                  <Server className="h-3.5 w-3.5" />
                </span>
                <h3 className="text-[14px] font-semibold">后端接口</h3>
                <span className="text-[11px] text-muted-foreground">{interfaces.length} 个接口 · {moduleGroups.length} 个模块</span>
              </div>
              {moduleGroups.length === 0 ? (
                <p className="mt-2.5 text-[12px] text-muted-foreground">未解析到后端接口</p>
              ) : (
                <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {moduleGroups.slice(0, showAllModules ? moduleGroups.length : MODULE_PREVIEW).map(([mod, count]) => (
                    <button
                      key={mod}
                      onClick={() => setModuleDialog(mod)}
                      className="flex items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-left transition-colors hover:border-primary/40 hover:bg-primary/5"
                    >
                      <span className="truncate text-[12.5px] font-medium">{mod}</span>
                      <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                        {count}
                      </span>
                    </button>
                  ))}
                  {moduleGroups.length > MODULE_PREVIEW && (
                    <button
                      type="button"
                      onClick={() => setShowAllModules((v) => !v)}
                      className="flex items-center justify-center gap-1 rounded-lg border border-dashed px-3 py-2 text-[11px] font-medium text-primary transition-colors hover:bg-primary/5"
                    >
                      {showAllModules ? (
                        <><ChevronUp className="h-3 w-3" /> 收起</>
                      ) : (
                        <><ChevronDown className="h-3 w-3" /> 展开其余 {moduleGroups.length - MODULE_PREVIEW} 个模块</>
                      )}
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* 连接：数据读写 */}
            <div className="flex flex-col items-center py-1.5">
              <div className="h-4 w-px bg-border" />
              <div className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-[11px] font-medium text-muted-foreground">
                <ArrowDown className="h-3 w-3 text-primary" />
                数据读写
              </div>
              <div className="h-4 w-px bg-border" />
            </div>

            {/* 第三层：数据表 */}
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.04] p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/10 text-amber-700">
                  <Database className="h-3.5 w-3.5" />
                </span>
                <h3 className="text-[14px] font-semibold">数据表</h3>
                <span className="text-[11px] text-muted-foreground">{tables.length} 张表</span>
              </div>
              {tables.length === 0 ? (
                <p className="mt-2.5 text-[12px] text-muted-foreground">未登记数据表</p>
              ) : (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {tables.slice(0, showAllTables ? tables.length : TABLE_PREVIEW).map((t) => (
                    <button
                      key={t.name}
                      type="button"
                      title={`${t.desc || t.name} · 点击查看字段档案`}
                      onClick={() => openTable(t)}
                      className="inline-flex items-center gap-1 rounded-lg border bg-card px-2 py-1 font-mono text-[11.5px] transition-colors hover:border-primary/40 hover:bg-primary/5"
                    >
                      <Database className="h-3 w-3 text-warning" />
                      {t.name}
                    </button>
                  ))}
                  {tables.length > TABLE_PREVIEW && (
                    <button
                      type="button"
                      onClick={() => setShowAllTables((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-lg border border-dashed px-2 py-1 text-[11px] font-medium text-primary transition-colors hover:bg-primary/5"
                    >
                      {showAllTables ? (
                        <><ChevronUp className="h-3 w-3" /> 收起</>
                      ) : (
                        <><ChevronDown className="h-3 w-3" /> 展开其余 {tables.length - TABLE_PREVIEW} 张表</>
                      )}
                    </button>
                  )}
                </div>
              )}
            </div>

            <p className="mt-3 text-center text-[11px] text-muted-foreground">
              数据来源：导入解析出的前端路由与 API 调用、后端接口档案、模块清单与数据表；重新导入项目后自动更新。
            </p>
          </div>
        )}
      </WikiSection>

      {/* 核心链路 */}
      <WikiSection id="chains" title="核心链路" hint={chains.length > 0 ? `${chains.length} 条链路` : '暂未登记'}>
        {chains.length === 0 ? (
          <WikiEmpty
            title="还没有登记核心链路"
            hint="导入项目时会按源码与 README 自动归纳核心链路；也可以在业务链路页查看已登记的流程。"
          />
        ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {chains.map((chain) => (
            <div key={chain.id} className="rounded-2xl border bg-card p-5">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <GitBranch className="h-3.5 w-3.5" />
                </span>
                <h3 className="text-[15px] font-semibold">{chain.name}</h3>
              </div>
              <p className="mt-1.5 text-xs leading-5 text-muted-foreground">{chain.desc}</p>
              <ol className="mt-4 space-y-3">
                {chain.steps.map((s, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary">
                      {i + 1}
                    </span>
                    <span className="text-[13px] leading-6">{s}</span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
        )}
      </WikiSection>

      {/* 技术分层 */}
      <WikiSection id="layers" title="技术分层" hint="用了什么技术、各自负责哪一层">
        {project.architecture && (
          <p className="mb-3 rounded-xl border border-dashed bg-muted/20 px-4 py-3 text-[13px] leading-6 text-muted-foreground">
            {project.architecture}
          </p>
        )}
        <Card className="overflow-hidden p-0">
          {layers.map((l, i) => (
            <div key={l.label} className={cn('grid grid-cols-[88px_1fr] gap-4 px-5 py-3.5 sm:grid-cols-[120px_1fr]', i !== layers.length - 1 && 'border-b')}>
              <div className="text-xs font-semibold text-muted-foreground">{l.label}</div>
              <div className="text-[13px] leading-6">{l.value}</div>
            </div>
          ))}
        </Card>
      </WikiSection>

      {/* 架构决策 */}
      <WikiSection id="adrs" title="架构决策" hint={adrs.length > 0 ? `${adrs.length} 条关键决策` : '暂未登记'}>
        {adrs.length === 0 ? (
          <WikiEmpty
            title="还没有登记架构决策"
            hint="导入项目时会尝试从 README 与源码推断关键决策；也可以打开知识助手让它分析补全档案。"
          />
        ) : (
          <div className="space-y-3">
            {adrs.map((a) => (
              <article
                key={a.code}
                id={`adr-${a.code}`}
                className={cn(
                  'scroll-mt-24 rounded-xl border bg-card p-4 transition-shadow sm:p-5',
                  focusId === `adr-${a.code}` && 'border-primary ring-2 ring-primary/40',
                )}
              >
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="rounded-md bg-violet-500/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-violet-700">
                    {a.code}
                  </span>
                  <h3 className="text-[15px] font-semibold leading-6 tracking-tight">{a.title}</h3>
                </div>
                <div className="mt-3 space-y-2">
                  <div className="grid grid-cols-[48px_1fr] gap-3">
                    <span className="pt-0.5 text-xs font-semibold text-muted-foreground">决策</span>
                    <p className="text-[13px] leading-6">{a.decision}</p>
                  </div>
                  <div className="grid grid-cols-[48px_1fr] gap-3">
                    <span className="pt-0.5 text-xs font-semibold text-muted-foreground">原因</span>
                    <p className="text-[13px] leading-6 text-muted-foreground">{a.reason}</p>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </WikiSection>

      {/* 前端页面 */}
      <WikiSection
        id="frontend"
        title="前端页面"
        hint={frontendPages.length > 0 ? `${frontendPages.length} 个页面 · 页面里的 API 调用已与后端接口关联` : '暂未解析到前端页面'}
      >
        {frontendPages.length === 0 ? (
          <WikiEmpty
            title="还没有解析到前端页面"
            hint="导入包含前端源码（React / Vue 等）的项目后，会自动识别页面路由与页面里的 API 调用，并关联到接口档案的「被谁调用」。"
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {frontendPages.map((pg, idx) => (
              <div
                key={pg.path}
                id={`page-${idx}`}
                className={cn(
                  'scroll-mt-24 rounded-xl border bg-card p-4 transition-shadow',
                  focusId === `page-${idx}` && 'border-primary ring-2 ring-primary/40',
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="flex min-w-0 items-center gap-2 text-[14px] font-semibold">
                    <Globe className="h-3.5 w-3.5 shrink-0 text-teal-600" />
                    <span className="truncate">{pg.name}</span>
                  </h3>
                  <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{pg.path}</span>
                </div>
                <div className="mt-1 truncate font-mono text-[10px] text-muted-foreground/80" title={pg.sourceFile}>
                  {pg.sourceFile}
                </div>
                {pg.apis.length === 0 ? (
                  <p className="mt-2.5 text-[12px] text-muted-foreground">该页面未解析到 API 调用</p>
                ) : (
                  <ul className="mt-3 space-y-1.5 border-t pt-2.5">
                    {pg.apis.map((a, i) => (
                      <li key={`${a.method}-${a.path}-${i}`} className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="rounded bg-muted px-1 py-0.5 font-mono text-[10px] font-semibold text-foreground/70">
                          {a.method}
                        </span>
                        <span className="break-all font-mono text-foreground/80">{a.path}</span>
                        {a.name && <span className="text-muted-foreground">· {a.name}</span>}
                        {a.interfaceId ? (
                          <button
                            onClick={() => code && openInterfaceDialog(code, a.interfaceId!)}
                            className="ml-auto inline-flex shrink-0 items-center gap-0.5 rounded border border-sky-500/30 bg-sky-500/5 px-1.5 py-0.5 font-mono text-[10px] font-medium text-sky-700 transition-colors hover:bg-sky-500/10"
                          >
                            {a.interfaceId} <ArrowRight className="h-2.5 w-2.5" />
                          </button>
                        ) : (
                          <span className="ml-auto shrink-0 text-[10px] text-muted-foreground/70">未匹配后端接口</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </WikiSection>

      {/* 模块地图 */}
      <WikiSection id="modules" title="模块地图" hint={`${modules.length} 个模块 · 点关联接口可直达接口档案`}>
        {modules.length === 0 ? (
          <WikiEmpty
            title="还没有登记模块"
            hint="新建项目时可按「模块名 | 说明」逐行填写，或导入 JSON 的 modules 字段补充。"
          />
        ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {modules.map((m) => {
            const related = interfaces.filter((a) => a.module === m.name);
            return (
              <div key={m.name} className="rounded-xl border bg-card p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-[14px] font-semibold">
                    <Boxes className="h-3.5 w-3.5 text-primary" /> {m.name}
                  </h3>
                  <span className="shrink-0 text-[11px] text-muted-foreground">负责人 {m.owner}</span>
                </div>
                <p className="mt-1.5 text-[13px] leading-6 text-muted-foreground">{m.desc}</p>
                {related.length > 0 && (
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t pt-2.5">
                    <span className="text-[11px] text-muted-foreground">关联接口：</span>
                    {related.map((a) => (
                      <button
                        key={a.interfaceId}
                        onClick={() => code && openInterfaceDialog(code, a.interfaceId)}
                        className="inline-flex items-center gap-1 rounded-md border border-sky-500/30 bg-sky-500/5 px-1.5 py-0.5 font-mono text-[10px] font-medium text-sky-700 transition-colors hover:bg-sky-500/10"
                      >
                        {a.interfaceId} <ArrowRight className="h-2.5 w-2.5" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        )}
      </WikiSection>

      {/* 数据表 */}
      <WikiSection
        id="tables"
        title="数据表"
        hint={`${tables.length} 张表 · 优先连接代码数据库读取，连接失败回退源码实体 / SQL 识别`}
        extra={
          <div className="flex flex-wrap gap-1.5">
            {isAdmin() && (
              <Button variant="outline" size="sm" className="h-7 gap-1 px-2 text-[11px]" onClick={() => openTable()}>
                <Database className="h-3 w-3" /> 新增数据表
              </Button>
            )}
            <Button variant="outline" size="sm" className="h-7 gap-1 px-2 text-[11px]" onClick={openDbSync}>
              <RefreshCw className="h-3 w-3" /> 从数据库同步
            </Button>
          </div>
        }
      >
        {(dbConfig?.note || dbConfig?.url) && (
          <p className="mb-3 rounded-md border bg-muted/30 px-3 py-2 text-[12px] leading-5 text-muted-foreground">
            {dbConfig.note || '已解析到数据源配置'}
            {dbConfig.url ? (
              <span className="ml-1 font-mono text-[11px]">
                · {maskDbUrl(dbConfig.url)}
                {dbConfig.sourceFile ? `（${dbConfig.sourceFile}）` : ''}
              </span>
            ) : null}
          </p>
        )}
        {tables.length === 0 ? (
          <WikiEmpty
            title="还没有登记数据表"
            hint="导入项目时会优先解析 application*.yml / properties 中的数据源并连接数据库读取真实表；连接失败时回退按源码里的 @TableName 注解、Entity 类或 CREATE TABLE 语句识别。也可以点右上角「从数据库同步」手动填写连接信息。"
          />
        ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[640px] text-left">
            <thead className="border-b bg-muted/40 text-[11px] text-muted-foreground">
              <tr>
                <th className="px-5 py-2.5 font-medium">表名</th>
                <th className="px-4 py-2.5 font-medium">说明</th>
                <th className="px-4 py-2.5 font-medium">来源</th>
                <th className="px-4 py-2.5 font-medium">所属模块</th>
                <th className="px-4 py-2.5 font-medium">关联接口</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {tables.map((t) => {
                const related = interfaces.filter((a) => a.relatedTables.includes(t.name));
                const srcLabel =
                  t.source === 'db' ? '数据库' : t.source === 'sql' ? 'SQL 建表' : t.source === 'entity' ? '源码实体' : '人工登记';
                return (
                  <tr
                    key={t.name}
                    id={`table-${t.name}`}
                    className={cn(
                      'align-top transition-colors hover:bg-muted/20',
                      focusId === `table-${t.name}` && 'bg-primary/5 ring-2 ring-inset ring-primary/40',
                    )}
                  >
                    <td className="whitespace-nowrap px-5 py-3">
                      <button
                        onClick={() => openTable(t)}
                        className="inline-flex items-center gap-1.5 rounded font-mono text-[12px] font-medium text-foreground transition-colors hover:text-primary hover:underline"
                        title="查看字段、类型、描述"
                      >
                        <Database className="h-3 w-3 text-warning" /> {t.name}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-[13px] leading-6 text-muted-foreground">
                      {t.desc}
                      {typeof t.columns === 'number' && t.columns > 0 && (
                        <span className="ml-1 text-[11px] text-muted-foreground/70">（{t.columns} 个字段）</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span
                        className={cn(
                          'inline-flex rounded px-1.5 py-0.5 text-[10px] font-medium',
                          t.source === 'db'
                            ? 'bg-emerald-500/10 text-emerald-700'
                            : 'bg-muted text-muted-foreground',
                        )}
                      >
                        {srcLabel}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-[12px]">{t.module || '—'}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {related.map((a) => (
                          <button
                            key={a.interfaceId}
                            onClick={() => code && openInterfaceDialog(code, a.interfaceId)}
                            className="inline-flex items-center gap-1 rounded-md border border-sky-500/30 bg-sky-500/5 px-1.5 py-0.5 font-mono text-[10px] font-medium text-sky-700 transition-colors hover:bg-sky-500/10"
                          >
                            {a.interfaceId}
                          </button>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
        )}
      </WikiSection>

      {/* 数据表字段详情 / 人工登记弹框 */}
      <Dialog open={tableOpen} onOpenChange={(v) => !tableBusy && setTableOpen(v)}>
        <DialogContent className="flex max-h-[88vh] w-[94vw] max-w-2xl flex-col gap-0 overflow-hidden rounded-2xl p-0">
          <DialogHeader className="shrink-0 border-b bg-card px-6 py-4">
            <DialogTitle className="flex items-center gap-2 text-[16px]">
              <Database className="h-4 w-4 text-primary" /> {editingTable ? `${editingTable.name} · 字段档案` : '新增数据表'}
            </DialogTitle>
            <DialogDescription className="text-xs leading-5">
              {isAdmin()
                ? '管理员可直接编辑；字段按每行「名称|类型|描述」填写。保存后写入服务端数据库。'
                : '只读查看表结构与字段说明；如需修改请联系管理员。'}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-6 py-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium">表名</label>
                <Input value={tableDraft.name} disabled={!!editingTable || !isAdmin()} onChange={(e) => setTableDraft({ ...tableDraft, name: e.target.value })} placeholder="如 app_users" className="font-mono" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">说明</label>
                <Input value={tableDraft.desc} disabled={!isAdmin()} onChange={(e) => setTableDraft({ ...tableDraft, desc: e.target.value })} placeholder="表用途" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">所属模块</label>
                <Input value={tableDraft.module} disabled={!isAdmin()} onChange={(e) => setTableDraft({ ...tableDraft, module: e.target.value })} placeholder="如 权限模块" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">负责人</label>
                <Input value={tableDraft.owner} disabled={!isAdmin()} onChange={(e) => setTableDraft({ ...tableDraft, owner: e.target.value })} />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">字段明细（名称 | 类型 | 描述，每行一个）</label>
              <textarea
                value={tableDraft.fields}
                disabled={!isAdmin()}
                onChange={(e) => setTableDraft({ ...tableDraft, fields: e.target.value })}
                rows={10}
                className="w-full rounded-md border border-input bg-card px-3 py-2 font-mono text-xs shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                placeholder={'id|bigint|主键\nname|varchar(64)|名称\ncreated_at|timestamp|创建时间'}
              />
            </div>
            {editingTable?.fields && editingTable.fields.length > 0 && (
              <div className="rounded-lg border">
                <div className="border-b bg-muted/40 px-3 py-2 text-[11px] font-medium">已识别字段（{editingTable.fields.length}）</div>
                <table className="w-full text-left text-xs">
                  <thead className="border-b text-[11px] text-muted-foreground">
                    <tr><th className="px-3 py-1.5 font-medium">字段</th><th className="px-3 py-1.5 font-medium">类型</th><th className="px-3 py-1.5 font-medium">描述</th></tr>
                  </thead>
                  <tbody className="divide-y">
                    {editingTable.fields.map((f) => (
                      <tr key={f.name}>
                        <td className="px-3 py-1.5 font-mono">{f.name}{f.primaryKey ? '（主键）' : ''}</td>
                        <td className="px-3 py-1.5 font-mono text-muted-foreground">{f.type}</td>
                        <td className="px-3 py-1.5 text-muted-foreground">{f.desc || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <div className="flex items-center justify-end gap-2 border-t px-6 py-3">
            <Button variant="outline" size="sm" onClick={() => setTableOpen(false)}>关闭</Button>
            {isAdmin() && (
              <Button size="sm" disabled={tableBusy} onClick={() => void saveTable()}>
                {tableBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                保存到数据库
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* 从数据库同步弹框 */}
      <Dialog open={dbOpen} onOpenChange={(v) => !dbBusy && setDbOpen(v)}>
        <DialogContent className="flex max-h-[88vh] w-[94vw] max-w-lg flex-col gap-0 overflow-hidden rounded-2xl p-0">
          <DialogHeader className="shrink-0 border-b bg-card px-6 py-4">
            <DialogTitle className="flex items-center gap-2 text-[16px]">
              <Database className="h-4 w-4 text-primary" /> 从数据库同步数据表
            </DialogTitle>
            <DialogDescription className="text-xs leading-5">
              连接代码配置的数据库，读取真实表清单与表注释。仅支持 PostgreSQL / MySQL，只执行只读查询；连接失败不会修改现有数据表。
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-6 py-4">
            <div className="space-y-1">
              <label className="text-xs font-medium">JDBC 连接串</label>
              <Input
                value={dbUrl}
                onChange={(e) => setDbUrl(e.target.value)}
                placeholder="jdbc:postgresql://localhost:5432/waterkb"
                className="font-mono text-[12px]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">用户名</label>
                <Input value={dbUser} onChange={(e) => setDbUser(e.target.value)} placeholder="postgres" className="font-mono text-[12px]" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">密码</label>
                <Input
                  type="password"
                  value={dbPass}
                  onChange={(e) => setDbPass(e.target.value)}
                  placeholder="数据库密码"
                  className="font-mono text-[12px]"
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Schema（选填）</label>
              <Input
                value={dbSchema}
                onChange={(e) => setDbSchema(e.target.value)}
                placeholder="PostgreSQL 默认 public；MySQL 默认当前库"
                className="font-mono text-[12px]"
              />
            </div>
            <p className="text-[11px] leading-5 text-muted-foreground">
              部署在 Docker 中时，连接串里的 localhost 会自动尝试宿主机地址 host.docker.internal。连接信息保存在服务端数据库（随项目档案同步，本机浏览器作离线缓存）。
            </p>
            {dbError && (
              <p className="rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-1.5 text-[12px] leading-5 text-destructive">
                {dbError}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center justify-end gap-2 border-t px-6 py-3">
            <Button variant="outline" size="sm" onClick={() => setDbOpen(false)} disabled={dbBusy}>
              取消
            </Button>
            <Button size="sm" onClick={runDbSync} disabled={dbBusy} className="gap-1.5">
              {dbBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              {dbBusy ? '正在连接数据库…' : '连接并同步'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* 源码线索 */}
      <WikiSection
        id="code"
        title="源码线索"
        hint={codeEvidence.length > 0 ? `${codeEvidence.length} 条关键词命中 · ${codeTopics.length} 个主题` : '暂未扫描到源码线索'}
        extra={
          codeEvidence.length > 0 ? (
            <button
              onClick={() => navigate(`${base}/code`)}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              查看全部线索 <ArrowRight className="h-3 w-3" />
            </button>
          ) : undefined
        }
      >
        {codeEvidence.length === 0 ? (
          <WikiEmpty
            title="还没有源码线索"
            hint="导入项目时会按主题（国密 / 加密与签名 / 鉴权与安全 / 数据与中间件 / 外部集成）扫描源码关键词，重新导入后自动生成。"
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {codeTopics.map(([topic, count]) => {
              const terms = Array.from(new Set(codeEvidence.filter((e) => e.topic === topic).map((e) => e.term)));
              return (
                <button
                  key={topic}
                  onClick={() => navigate(`${base}/code?topic=${encodeURIComponent(topic)}`)}
                  className="rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/40 hover:bg-primary/[0.03]"
                >
                  <div className="flex items-center gap-2">
                    <Code2 className="h-3.5 w-3.5 text-primary" />
                    <h3 className="text-[14px] font-semibold">{topic}</h3>
                    <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">{count} 条命中</span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {terms.slice(0, 8).map((t) => (
                      <span key={t} className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground/75">
                        {t}
                      </span>
                    ))}
                    {terms.length > 8 && (
                      <span className="text-[10px] text-muted-foreground">+{terms.length - 8}</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </WikiSection>
    </WikiPage>

    <Dialog open={!!moduleDialog} onOpenChange={(v) => !v && setModuleDialog(null)}>
      <DialogContent className="max-h-[75vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base">{moduleDialog} 的接口</DialogTitle>
          <DialogDescription className="text-xs">点任意接口直接查看详情，当前页面不会跳转。</DialogDescription>
        </DialogHeader>
        <div className="mt-2 space-y-1.5">
          {(interfaces.filter((a) => (a.module || '未分组') === moduleDialog)).map((a) => (
            <button
              key={a.interfaceId}
              onClick={() => {
                const mod = moduleDialog ?? '未分组';
                setModuleDialog(null);
                if (code) openInterfaceDialog(code, a.interfaceId, `返回 ${mod} 模块`, () => setModuleDialog(mod));
              }}
              className="flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left transition-colors hover:border-primary/40 hover:bg-primary/5"
            >
              <span className="font-mono text-[11px] text-primary">{a.interfaceId}</span>
              <span className="min-w-0 flex-1 truncate text-[12px]">{a.name}</span>
              <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{a.method} {a.path}</span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
    </>
  );
}
