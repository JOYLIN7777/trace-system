import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowRight, ChevronDown, ChevronUp, ChevronRight, Database, Boxes, GitBranch, Globe, Code2, MonitorSmartphone, Server, Plus, Pencil, Trash2, Loader2 } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { WikiPage, WikiSection, WikiEmpty } from '@/components/wiki/WikiPage';
import { getProjectScope } from '@/lib/project';
import { canEdit, editProject } from '@/lib/archiveEdit';
import { openInterfaceDialog } from '@/lib/interfaceDialog';
import { DATA_TABLES_CHANGED, openTableDialog } from '@/lib/dataTableDialog';
import { PROJECTS_CHANGED_EVENT } from '@/lib/projectStore';
import { cn } from '@/lib/utils';
import type { FrontendPageArchive, ModuleItem, AdrItem } from '@/types';

/** 与接口档案列表保持一致的 HTTP 方法配色 */
const methodColor: Record<string, string> = {
  GET: 'text-emerald-700 bg-emerald-500/10', POST: 'text-primary bg-primary/10',
  PUT: 'text-amber-700 bg-amber-500/10', DELETE: 'text-destructive bg-destructive/10',
  PATCH: 'text-amber-700 bg-amber-500/10',
};

/** 系统架构：核心链路 + 技术分层 + 架构决策 + 前端页面 + 模块地图 + 数据表，用右侧目录快速跳转 */
export default function ProjectArchitecture() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [refreshTick, setRefreshTick] = useState(0);
  const scope = useMemo(() => getProjectScope(code), [code, refreshTick]);
  /** 从助手/链接带 ?open=ADR-004 或 ?open=PAGE-%2Fxxx 进入时，滚动定位并短暂高亮对应条目 */
  const open = searchParams.get('open') ?? '';
  const fromAssistant = searchParams.get('fromAssistant') === '1';
  const [focusId, setFocusId] = useState<string | null>(null);
  // 数据表编辑/同步已收敛到全局弹框，页面只监听数据变化刷新
  useEffect(() => {
    const refresh = () => setRefreshTick((v) => v + 1);
    window.addEventListener(DATA_TABLES_CHANGED, refresh);
    window.addEventListener(PROJECTS_CHANGED_EVENT, refresh);
    return () => {
      window.removeEventListener(DATA_TABLES_CHANGED, refresh);
      window.removeEventListener(PROJECTS_CHANGED_EVENT, refresh);
    };
  }, []);
  // 架构图三层默认只展示前若干个，点「展开全部」后展示完整清单
  const [showAllPages, setShowAllPages] = useState(false);
  const [showAllModules, setShowAllModules] = useState(false);
  const [moduleDialog, setModuleDialog] = useState<string | null>(null);
  const [moduleSearch, setModuleSearch] = useState('');
  const [moduleSort, setModuleSort] = useState<'count' | 'name'>('count');
  const [moduleDialogSearch, setModuleDialogSearch] = useState('');
  const [pageDialog, setPageDialog] = useState<FrontendPageArchive | null>(null);
  const [showAllTables, setShowAllTables] = useState(false);
  /** 管理员编辑模块 / 架构决策 */
  const [moduleEditing, setModuleEditing] = useState<ModuleItem | 'new' | null>(null);
  const [adrEditing, setAdrEditing] = useState<AdrItem | 'new' | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [moduleDraft, setModuleDraft] = useState({ name: '', desc: '', owner: '' });
  const [adrDraft, setAdrDraft] = useState({ code: '', title: '', decision: '', reason: '' });
  const PAGE_PREVIEW = 12;
  const MODULE_PREVIEW = 12;
  const TABLE_PREVIEW = 16;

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
      const page = (scope.project.frontendPages ?? []).find((pg) => pg.path === p);
      if (page) setPageDialog(page);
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

  const chains = project.chains ?? [];
  const modules = project.modules ?? [];
  const adrs = project.adrs ?? [];
  const frontendPages = project.frontendPages ?? [];
  const codeEvidence = project.codeEvidence ?? [];

  /** 模块导航卡：接口数、关联表数与高频接口，一眼能看出模块规模 */
  const moduleCards = modules
    .map((m) => {
      // 模块名在导入时去掉了"模块"后缀，接口档案的 module 可能仍带后缀，匹配时两边都归一化
      const normMod = (v: string) => (v ?? '').trim().replace(/\s*模块$/, '').toLowerCase();
      const mKey = normMod(m.name);
      const related = interfaces.filter((a) => normMod(a.module) === mKey);
      const tableCount = tables.filter((t) => normMod(t.module) === mKey).length;
      // 旧数据 desc 里写死了"N个接口，如：..."，数量会随档案变化而过期，剥掉只留举例
      const desc = (m.desc ?? '').replace(/^\d+\s*个接口[，,]\s*/, '');
      return { ...m, desc, related, tableCount };
    })
    .filter((m) => {
      const q = moduleSearch.trim().toLowerCase();
      if (!q) return true;
      return m.name.toLowerCase().includes(q)
        || (m.desc ?? '').toLowerCase().includes(q)
        || m.related.some((a) => `${a.interfaceId} ${a.name} ${a.path}`.toLowerCase().includes(q));
    })
    .sort((a, b) => moduleSort === 'count'
      ? b.related.length - a.related.length
      : a.name.localeCompare(b.name, 'zh-CN'));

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
    { id: 'modules', label: '模块导航' },
    { id: 'code', label: '源码线索' },
  ];

  /* ===== 管理员编辑：模块 / 架构决策 ===== */
  function openModuleEditor(m?: ModuleItem) {
    if (m) {
      const orig = modules.find((x) => x.name === m.name) ?? m;
      setModuleEditing(orig);
      setModuleDraft({ name: orig.name, desc: orig.desc ?? '', owner: orig.owner ?? '' });
    } else {
      setModuleEditing('new');
      setModuleDraft({ name: '', desc: '', owner: '' });
    }
  }
  async function saveModule() {
    if (!code || !moduleDraft.name.trim()) return;
    setEditSaving(true);
    try {
      await editProject(code, (cur) => {
        const list = cur.modules ?? [];
        const item: ModuleItem = { name: moduleDraft.name.trim(), desc: moduleDraft.desc, owner: moduleDraft.owner };
        if (moduleEditing === 'new') return { modules: [...list, item] };
        return { modules: list.map((m) => m.name === (moduleEditing as ModuleItem).name ? item : m) };
      }, '模块已保存');
      setModuleEditing(null);
    } finally {
      setEditSaving(false);
    }
  }
  async function deleteModule(name: string) {
    if (!code || !window.confirm(`确定删除模块「${name}」？`)) return;
    setEditSaving(true);
    try {
      await editProject(code, (cur) => ({ modules: (cur.modules ?? []).filter((m) => m.name !== name) }), '模块已删除');
    } finally {
      setEditSaving(false);
    }
  }
  function openAdrEditor(a?: AdrItem) {
    if (a) {
      setAdrEditing(a);
      setAdrDraft({ code: a.code, title: a.title, decision: a.decision, reason: a.reason });
    } else {
      setAdrEditing('new');
      setAdrDraft({ code: '', title: '', decision: '', reason: '' });
    }
  }
  async function saveAdr() {
    if (!code || !adrDraft.code.trim() || !adrDraft.title.trim()) return;
    setEditSaving(true);
    try {
      await editProject(code, (cur) => {
        const list = cur.adrs ?? [];
        const item: AdrItem = {
          code: adrDraft.code.trim(), title: adrDraft.title.trim(),
          decision: adrDraft.decision, reason: adrDraft.reason,
        };
        if (adrEditing === 'new') return { adrs: [...list, item] };
        return { adrs: list.map((a) => a.code === (adrEditing as AdrItem).code ? item : a) };
      }, '架构决策已保存');
      setAdrEditing(null);
    } finally {
      setEditSaving(false);
    }
  }
  async function deleteAdr(adrCode: string) {
    if (!code || !window.confirm(`确定删除架构决策「${adrCode}」？`)) return;
    setEditSaving(true);
    try {
      await editProject(code, (cur) => ({ adrs: (cur.adrs ?? []).filter((a) => a.code !== adrCode) }), '架构决策已删除');
    } finally {
      setEditSaving(false);
    }
  }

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
                <p className="mt-2.5 text-[12px] text-muted-foreground">未解析到前端页面</p>
              ) : (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {frontendPages.slice(0, showAllPages ? frontendPages.length : PAGE_PREVIEW).map((pg) => (
                    <button
                      key={pg.path}
                      type="button"
                      title={`${pg.path} · 点击查看页面调用的 API`}
                      onClick={() => setPageDialog(pg)}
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
                      onClick={() => { setModuleDialogSearch(''); setModuleDialog(mod); }}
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
                      onClick={() => openTableDialog(t.name)}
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
      <WikiSection id="adrs" title="架构决策" hint={adrs.length > 0 ? `${adrs.length} 条关键决策` : '暂未登记'}
        extra={canEdit() ? (
          <Button size="sm" className="h-7 gap-1 text-[11px]" onClick={() => openAdrEditor()}>
            <Plus className="h-3 w-3" /> 新增决策
          </Button>
        ) : undefined}
      >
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
                  {canEdit() && (
                    <div className="ml-auto flex items-center gap-1">
                      <button
                        onClick={() => openAdrEditor(a)}
                        title="编辑决策"
                        className="rounded p-1.5 text-muted-foreground/60 transition-colors hover:bg-muted hover:text-primary"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => void deleteAdr(a.code)}
                        title="删除决策"
                        className="rounded p-1.5 text-muted-foreground/60 transition-colors hover:bg-muted hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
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

      {/* 模块地图 */}
      <WikiSection
        id="modules"
        title="模块导航"
        hint={`${modules.length} 个模块 · 点卡片查看该模块全部接口`}
        extra={
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              value={moduleSearch}
              onChange={(e) => setModuleSearch(e.target.value)}
              placeholder="搜模块或接口"
              className="h-7 w-36 rounded-md border border-input bg-card px-2 text-[11px] shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <button
              onClick={() => setModuleSort((v) => (v === 'count' ? 'name' : 'count'))}
              className="h-7 rounded-md border px-2 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
            >
              {moduleSort === 'count' ? '按接口数' : '按名称'}
            </button>
            {canEdit() && (
              <Button size="sm" className="ml-auto h-7 gap-1 text-[11px]" onClick={() => openModuleEditor()}>
                <Plus className="h-3 w-3" /> 新增模块
              </Button>
            )}
          </div>
        }
      >
        {modules.length === 0 ? (
          <WikiEmpty
            title="还没有登记模块"
            hint="导入项目时会自动识别模块，也可以在源头文件里维护 modules。"
          />
        ) : moduleCards.length === 0 ? (
          <WikiEmpty title="没有匹配的模块" hint="换个关键词试试。" />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {moduleCards.map((m) => (
              <div
                key={m.name}
                role="button"
                tabIndex={0}
                onClick={() => { setModuleDialogSearch(''); setModuleDialog(m.name); }}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { setModuleDialogSearch(''); setModuleDialog(m.name); } }}
                className="cursor-pointer rounded-xl border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-primary/[0.03]"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="flex min-w-0 items-center gap-2 text-[14px] font-semibold">
                    <Boxes className="h-3.5 w-3.5 shrink-0 text-primary" />
                    <span className="truncate">{m.name}</span>
                  </h3>
                  <div className="flex shrink-0 items-center gap-1">
                    <span className="text-[11px] text-muted-foreground">
                      {m.related.length} 个接口{m.tableCount > 0 ? ` · ${m.tableCount} 张表` : ''}
                    </span>
                    {canEdit() && (
                      <>
                        <button
                          onClick={(e) => { e.stopPropagation(); openModuleEditor(m); }}
                          title="编辑模块"
                          className="rounded p-1 text-muted-foreground/60 transition-colors hover:bg-muted hover:text-primary"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); void deleteModule(m.name); }}
                          title="删除模块"
                          className="rounded p-1 text-muted-foreground/60 transition-colors hover:bg-muted hover:text-destructive"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {m.owner && <p className="mt-1 text-[11px] text-muted-foreground">负责人 {m.owner}</p>}
                {m.desc && <p className="mt-1.5 line-clamp-2 text-[12px] leading-5 text-muted-foreground">{m.desc}</p>}
                {m.related.length > 0 && (
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t pt-2.5">
                    {m.related.slice(0, 3).map((a) => (
                      <button
                        key={a.interfaceId}
                        onClick={(e) => {
                          e.stopPropagation();
                          // 从卡片上的接口标签直接进入详情：关闭后直接回架构页，不再弹模块列表那一层
                          if (code) openInterfaceDialog(code, a.interfaceId);
                        }}
                        className="inline-flex max-w-[160px] items-center gap-1 rounded-md border border-sky-500/30 bg-sky-500/5 px-1.5 py-0.5 font-mono text-[10px] text-sky-700 transition-colors hover:bg-sky-500/10"
                      >
                        <span className="truncate">{a.interfaceId}</span>
                      </button>
                    ))}
                    {m.related.length > 3 && (
                      <span className="text-[10px] text-muted-foreground">+{m.related.length - 3}</span>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </WikiSection>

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

    <Dialog open={!!moduleDialog} onOpenChange={(v) => !v && setModuleDialog(null)} modal={!fromAssistant}>
      <DialogContent assistantSafe={fromAssistant} className="max-h-[75vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base">{moduleDialog} 的接口</DialogTitle>
          <DialogDescription className="text-xs">点任意接口直接查看详情，当前页面不会跳转。</DialogDescription>
        </DialogHeader>
        <div className="mt-2">
          <input
            value={moduleDialogSearch}
            onChange={(e) => setModuleDialogSearch(e.target.value)}
            placeholder="搜接口编号、名称或路径"
            className="h-8 w-full rounded-md border border-input bg-card px-2 text-[11px] shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <div className="mt-2 space-y-1.5">
          {(interfaces.filter((a) => {
            // 与卡片计数一致：模块名去掉"模块"后缀再比较
            const normMod = (v: string) => (v ?? '').trim().replace(/\s*模块$/, '');
            if (normMod(a.module || '未分组') !== normMod(moduleDialog ?? '')) return false;
            const q = moduleDialogSearch.trim().toLowerCase();
            return !q || `${a.interfaceId} ${a.name} ${a.path}`.toLowerCase().includes(q);
          })).map((a) => (
            <button
              key={a.interfaceId}
              onClick={() => {
                const mod = moduleDialog ?? '未分组';
                setModuleDialog(null);
                if (code) openInterfaceDialog(code, a.interfaceId, `返回 ${mod} 模块`, () => setModuleDialog(mod), fromAssistant);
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

    <Dialog open={!!pageDialog} onOpenChange={(v) => !v && setPageDialog(null)} modal={!fromAssistant}>
      <DialogContent assistantSafe={fromAssistant} className="max-h-[75vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Globe className="h-4 w-4 text-teal-600" /> {pageDialog?.name} 调用的 API
          </DialogTitle>
          <DialogDescription className="text-xs">
            {pageDialog?.path} · {pageDialog?.sourceFile}
          </DialogDescription>
        </DialogHeader>
        {!pageDialog || pageDialog.apis.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">该页面没有解析到 API 调用</p>
        ) : (
          <div className="mt-2 space-y-1.5">
            {pageDialog.apis.map((a, i) => {
              const linked = interfaces.find((x) => x.interfaceId === a.interfaceId);
              // 与接口档案列表保持同一套字段：方法 / 名称 / 编号 / 模块 / 路径 / 摘要
              // 未匹配后端的条目 a.name 里存的是解析时的长说明（"前端发起的...未匹配..."），不展示，只留路径
              const title = linked?.name || a.path;
              const summary = linked?.summary || '';
              const module = linked?.module || '';
              const canOpen = Boolean(a.interfaceId && code);
              return (
                <button
                  key={`${a.method}-${a.path}-${i}`}
                  disabled={!canOpen}
                  onClick={() => {
                    if (!canOpen) return;
                    const pg = pageDialog;
                    setPageDialog(null);
                    openInterfaceDialog(code!, a.interfaceId!, `返回 ${pg.name}`, () => setPageDialog(pg), fromAssistant);
                  }}
                  className={cn(
                    'group flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors',
                    canOpen ? 'cursor-pointer hover:border-primary/40 hover:bg-muted/30' : 'cursor-default opacity-70',
                  )}
                >
                  <span className={cn('mt-0.5 w-[46px] shrink-0 rounded-md py-0.5 text-center font-mono text-[10px] font-bold', methodColor[a.method] ?? 'bg-muted text-muted-foreground')}>
                    {a.method}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-medium">{title}</span>
                      {a.interfaceId && <span className="font-mono text-[11px] text-muted-foreground">{a.interfaceId}</span>}
                      {module && <Badge variant="outline" className="text-[10px] font-normal">{module}</Badge>}
                    </span>
                    <span className="mt-1 block truncate font-mono text-[11px] text-muted-foreground">{a.path}</span>
                    {summary && <span className="mt-0.5 block truncate text-[12px] text-muted-foreground">{summary}</span>}
                  </span>
                  {canOpen ? (
                    <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground/40 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                  ) : (
                    <span className="mt-1 shrink-0 text-[10px] text-muted-foreground">未匹配</span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>

    {/* 新增/编辑模块弹框（管理员） */}
    <Dialog open={!!moduleEditing} onOpenChange={(v) => !v && setModuleEditing(null)}>
      <DialogContent className="flex max-h-[88vh] w-[94vw] max-w-lg flex-col gap-0 overflow-hidden rounded-2xl p-0">
        <DialogHeader className="shrink-0 border-b p-5 pb-4">
          <DialogTitle>{moduleEditing === 'new' ? '新增模块' : '编辑模块'}</DialogTitle>
          <DialogDescription className="text-xs">模块名称、简介与负责人，用于模块导航卡片。</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
          <div>
            <label className="mb-1 block text-xs font-medium">模块名称</label>
            <Input value={moduleDraft.name} onChange={(e) => setModuleDraft({ ...moduleDraft, name: e.target.value })} placeholder="如：用户中心" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">简介</label>
            <textarea value={moduleDraft.desc} onChange={(e) => setModuleDraft({ ...moduleDraft, desc: e.target.value })} rows={4} placeholder="这一模块负责什么" className="w-full rounded-md border bg-background px-2.5 py-2 text-xs" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">负责人</label>
            <Input value={moduleDraft.owner} onChange={(e) => setModuleDraft({ ...moduleDraft, owner: e.target.value })} className="h-8 text-xs" />
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t px-5 py-3">
          <Button variant="outline" size="sm" onClick={() => setModuleEditing(null)}>取消</Button>
          <Button size="sm" disabled={editSaving || !moduleDraft.name.trim()} onClick={() => void saveModule()}>
            {editSaving ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null} 保存
          </Button>
        </div>
      </DialogContent>
    </Dialog>

    {/* 新增/编辑架构决策弹框（管理员） */}
    <Dialog open={!!adrEditing} onOpenChange={(v) => !v && setAdrEditing(null)}>
      <DialogContent className="flex max-h-[88vh] w-[94vw] max-w-xl flex-col gap-0 overflow-hidden rounded-2xl p-0">
        <DialogHeader className="shrink-0 border-b p-5 pb-4">
          <DialogTitle>{adrEditing === 'new' ? '新增架构决策' : '编辑架构决策'}</DialogTitle>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
          <div className="grid grid-cols-[120px_1fr] gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium">编号</label>
              <Input value={adrDraft.code} onChange={(e) => setAdrDraft({ ...adrDraft, code: e.target.value })} placeholder="如：ADR-005" className="h-8 text-xs font-mono" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">标题</label>
              <Input value={adrDraft.title} onChange={(e) => setAdrDraft({ ...adrDraft, title: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">决策</label>
            <textarea value={adrDraft.decision} onChange={(e) => setAdrDraft({ ...adrDraft, decision: e.target.value })} rows={4} className="w-full rounded-md border bg-background px-2.5 py-2 text-xs" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">原因</label>
            <textarea value={adrDraft.reason} onChange={(e) => setAdrDraft({ ...adrDraft, reason: e.target.value })} rows={3} className="w-full rounded-md border bg-background px-2.5 py-2 text-xs" />
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t px-5 py-3">
          <Button variant="outline" size="sm" onClick={() => setAdrEditing(null)}>取消</Button>
          <Button size="sm" disabled={editSaving || !adrDraft.code.trim() || !adrDraft.title.trim()} onClick={() => void saveAdr()}>
            {editSaving ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null} 保存
          </Button>
        </div>
      </DialogContent>
    </Dialog>
    </>
  );
}
