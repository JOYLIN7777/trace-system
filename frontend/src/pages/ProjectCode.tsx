import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Check, ChevronDown, Code2, Copy, Database, FileCode2, Link2, RefreshCw, Search, X, Plus, Trash2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { WikiPage, WikiSection, WikiEmpty } from '@/components/wiki/WikiPage';
import { getProjectScope } from '@/lib/project';
import { canEdit, editProject } from '@/lib/archiveEdit';
import { openInterfaceDialog } from '@/lib/interfaceDialog';
import { DATA_TABLES_CHANGED, openDbSyncDialog, openTableDialog } from '@/lib/dataTableDialog';
import { PROJECTS_CHANGED_EVENT } from '@/lib/projectStore';
import { isAdmin } from '@/lib/auth';
import { cn } from '@/lib/utils';
import type { InterfaceArchive, ModuleItem, CodeEvidence } from '@/types';

const normPath = (s: string) => s.replace(/\\/g, '/');

/** 命中文件落在哪个模块（优先按项目登记模块名匹配，其次按常见目录判断） */
function moduleOf(file: string, modules: ModuleItem[]): string {
  const p = normPath(file).toLowerCase();
  const hit = modules.find((m) => m.name.length >= 2 && p.includes(m.name.toLowerCase()));
  if (hit) return hit.name;
  if (p.includes('/security/') || p.includes('/auth')) return '安全模块';
  if (p.includes('frontend') || p.includes('/src/api/')) return '前端模块';
  if (p.includes('/src/main/java/')) return '后端模块';
  return '其他';
}

/** 按文件名与路径关键词关联接口，给「这条代码证据支撑哪个接口」一个可核对的入口 */
function interfacesOf(file: string, interfaces: InterfaceArchive[]): InterfaceArchive[] {
  const p = normPath(file).toLowerCase();
  const tokens = p.split(/[/.\\-]/).filter((t) => t.length >= 4 && !['java', 'main', 'src', 'com', 'frontend'].includes(t));
  if (tokens.length === 0) return [];
  return interfaces.filter((a) => {
    const hay = `${a.path} ${a.name} ${a.module} ${a.summary}`.toLowerCase();
    return tokens.some((t) => hay.includes(t));
  }).slice(0, 3);
}

/**
 * 源码线索：导入项目时扫描源码得到的关键词命中证据（国密 / 加密与签名 / 鉴权与安全 / 数据与中间件 / 外部集成）。
 * 支持 ?topic= 从知识助手或知识检索跳转过来直接定位某个主题；同时展示导入时从 Entity / SQL 识别的数据表。
 */
export default function ProjectCode() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [refreshTick, setRefreshTick] = useState(0);
  useEffect(() => {
    const refresh = () => setRefreshTick((v) => v + 1);
    window.addEventListener(DATA_TABLES_CHANGED, refresh);
    window.addEventListener(PROJECTS_CHANGED_EVENT, refresh);
    return () => {
      window.removeEventListener(DATA_TABLES_CHANGED, refresh);
      window.removeEventListener(PROJECTS_CHANGED_EVENT, refresh);
    };
  }, []);
  const scope = useMemo(() => getProjectScope(code), [code, refreshTick]);

  const evidence = scope?.project.codeEvidence ?? [];
  const dataTables = scope?.tables ?? [];

  /** 按主题分组，保持导入时的主题顺序（国密在前） */
  const topicGroups = useMemo(() => {
    const map = new Map<string, typeof evidence>();
    for (const e of evidence) {
      const list = map.get(e.topic) ?? [];
      list.push(e);
      map.set(e.topic, list);
    }
    return Array.from(map.entries()).map(([topic, items]) => ({ topic, items }));
  }, [evidence]);

  const modules = scope?.project.modules ?? [];
  const interfaces = scope?.interfaces ?? [];
  const summary = useMemo(() => {
    const files = new Set(evidence.map((e) => normPath(e.file)));
    const moduleHits = new Map<string, number>();
    const related = new Map<string, InterfaceArchive>();
    for (const e of evidence) {
      const m = moduleOf(e.file, modules);
      moduleHits.set(m, (moduleHits.get(m) ?? 0) + 1);
      for (const a of interfacesOf(e.file, interfaces)) related.set(a.interfaceId, a);
    }
    return {
      topics: topicGroups.length,
      files: files.size,
      modules: Array.from(moduleHits.entries()).sort((a, b) => b[1] - a[1]),
      interfaces: Array.from(related.values()).slice(0, 6),
    };
  }, [evidence, topicGroups, modules, interfaces]);

  const [expandedContext, setExpandedContext] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState('');
  function copyText(key: string, text: string) {
    void navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(key);
    window.setTimeout(() => setCopied((cur) => (cur === key ? '' : cur)), 1500);
  }

  /** 管理员补充 / 删除源码线索 */
  const [evidenceEditing, setEvidenceEditing] = useState(false);
  const [evidenceSaving, setEvidenceSaving] = useState(false);
  const [evDraft, setEvDraft] = useState({ topic: '', term: '', file: '', line: '1', snippet: '' });

  function openEvidenceEditor() {
    setEvDraft({ topic: '', term: '', file: '', line: '1', snippet: '' });
    setEvidenceEditing(true);
  }
  async function saveEvidence() {
    if (!code || !evDraft.topic.trim() || !evDraft.file.trim()) return;
    setEvidenceSaving(true);
    try {
      const item: CodeEvidence = {
        topic: evDraft.topic.trim(),
        term: evDraft.term.trim(),
        file: evDraft.file.trim(),
        line: Number(evDraft.line) || 1,
        snippet: evDraft.snippet,
      };
      await editProject(code, (cur) => ({ codeEvidence: [...(cur.codeEvidence ?? []), item] }), '源码线索已补充');
      setEvidenceEditing(false);
    } finally {
      setEvidenceSaving(false);
    }
  }
  async function deleteEvidence(e: CodeEvidence) {
    if (!code || !window.confirm(`确定删除这条源码线索（${e.file}:${e.line}）？`)) return;
    setEvidenceSaving(true);
    try {
      await editProject(code, (cur) => ({
        codeEvidence: (cur.codeEvidence ?? []).filter((x) => !(
          x.topic === e.topic && x.file === e.file && x.line === e.line
          && x.term === e.term && x.snippet === e.snippet
        )),
      }), '源码线索已删除');
    } finally {
      setEvidenceSaving(false);
    }
  }

  if (!scope || !code) {
    return (
      <Card className="flex flex-col items-center justify-center gap-3 p-12 text-center">
        <div className="text-base font-semibold">项目不存在或已下线</div>
        <button onClick={() => navigate('/')} className="text-sm text-primary hover:underline">返回项目列表</button>
      </Card>
    );
  }

  const activeTopic = searchParams.get('topic') ?? '';
  /** 引用归因定位参数：?file=源码路径&line=行号（回答里的「文件:行号」链接会带过来） */
  const fileParam = (searchParams.get('file') ?? '').trim();
  const lineParam = Number(searchParams.get('line') ?? '') || undefined;
  /** 命中的目标证据（按 文件 + 行号 匹配；只有文件时取该文件第一条） */
  const target = useMemo(() => {
    if (!fileParam) return null;
    const norm = (s: string) => s.replace(/\\/g, '/');
    const base = (s: string) => {
      const n = norm(s);
      const i = n.lastIndexOf('/');
      return i >= 0 ? n.slice(i + 1) : n;
    };
    const f = norm(fileParam);
    const candidates = evidence.filter((e) => {
      const ef = norm(e.file);
      return ef === f || ef.endsWith(`/${f}`) || f.endsWith(`/${ef}`) || base(ef) === base(f);
    });
    const hit = (lineParam ? candidates.find((e) => e.line === lineParam) : undefined) ?? candidates[0];
    return hit ? { topic: hit.topic, file: hit.file, line: hit.line, key: `${hit.topic}|${hit.file}|${hit.line}` } : null;
  }, [evidence, fileParam, lineParam]);

  // 定位参数变化后滚动到目标行并高亮
  const itemRefs = useRef<Record<string, HTMLLIElement | null>>({});
  useEffect(() => {
    if (!target) return;
    const timer = window.setTimeout(() => {
      itemRefs.current[target.key]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [target]);

  const visibleGroups = activeTopic && !(fileParam && target && target.topic !== activeTopic)
    ? topicGroups.filter((g) => g.topic === activeTopic)
    : topicGroups;

  const clearLocate = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('file');
    next.delete('line');
    setSearchParams(next, { replace: true });
  };

  const setTopic = (topic: string) => {
    const next = new URLSearchParams(searchParams);
    if (topic) next.set('topic', topic);
    else next.delete('topic');
    setSearchParams(next, { replace: true });
  };

  const toc = [
    { id: 'summary', label: '先看结论' },
    { id: 'evidence', label: '关键词命中' },
    { id: 'tables', label: '识别数据表' },
  ];

  return (
    <WikiPage
      eyebrow="源码"
      title="源码线索"
      lead="想知道项目用了哪些技术、实现落在哪些文件，或者要核对助手回答的依据，看这里。每条命中都能展开相邻代码、复制文件位置，并关联到相关接口。"
      meta={
        <>
          <span>{evidence.length} 条源码线索</span>
          <span>{topicGroups.length} 个主题</span>
          <span>{dataTables.length} 张识别数据表</span>
        </>
      }
      toc={toc}
    >
      <WikiSection
        id="summary"
        title="先看结论"
        hint="这份项目涉及哪些技术、落在哪些模块，以及相关的接口"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: '源码线索', value: evidence.length, unit: '条' },
            { label: '技术主题', value: summary.topics, unit: '个' },
            { label: '涉及文件', value: summary.files, unit: '个' },
            { label: '覆盖模块', value: summary.modules.length, unit: '个' },
          ].map((c) => (
            <div key={c.label} className="rounded-xl border bg-card px-4 py-3">
              <div className="text-[11px] text-muted-foreground">{c.label}</div>
              <div className="mt-1 text-xl font-semibold tabular-nums">{c.value}<span className="ml-1 text-xs font-normal text-muted-foreground">{c.unit}</span></div>
            </div>
          ))}
        </div>
        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          <div className="rounded-xl border bg-card p-4">
            <div className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold"><Code2 className="h-3.5 w-3.5 text-primary" /> 涉及模块</div>
            <div className="flex flex-wrap gap-1.5">
              {summary.modules.length === 0 ? <span className="text-xs text-muted-foreground">暂无</span> : summary.modules.map(([name, n]) => (
                <span key={name} className="rounded-md bg-muted px-2 py-1 text-[11px]">{name} <b className="ml-1 text-primary">{n}</b></span>
              ))}
            </div>
          </div>
          <div className="rounded-xl border bg-card p-4">
            <div className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold"><Link2 className="h-3.5 w-3.5 text-primary" /> 相关接口</div>
            <div className="flex flex-wrap gap-1.5">
              {summary.interfaces.length === 0 ? <span className="text-xs text-muted-foreground">暂无可关联接口</span> : summary.interfaces.map((a) => (
                <button
                  key={a.interfaceId}
                  onClick={() => openInterfaceDialog(code, a.interfaceId)}
                  className="rounded-md bg-primary/10 px-2 py-1 font-mono text-[11px] text-primary transition-colors hover:bg-primary/20"
                >
                  {a.interfaceId} {a.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      </WikiSection>

      <WikiSection
        id="evidence"
        title="关键词命中"
        hint={evidence.length > 0 ? `${evidence.length} 条 · 点击主题筛选` : '暂未扫描到源码线索'}
        extra={canEdit() ? (
          <Button variant="outline" size="sm" className="h-7 gap-1 px-2 text-[11px]" onClick={openEvidenceEditor}>
            <Plus className="h-3 w-3" /> 补充线索
          </Button>
        ) : undefined}
      >
        {evidence.length === 0 ? (
          <WikiEmpty
            title="还没有源码线索"
            hint="重新导入项目（本地文件夹或 GitHub 地址）时会自动扫描源码关键词；若项目确实不涉及这些主题，这里为空是正常的。"
          />
        ) : (
          <>
            {/* 主题筛选 */}
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <button
                onClick={() => setTopic('')}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors',
                  !activeTopic
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border text-muted-foreground hover:bg-muted/50 hover:text-foreground',
                )}
              >
                <Search className="h-3.5 w-3.5" /> 全部主题
                <span className="rounded-full bg-background/70 px-1.5 text-[10px]">{evidence.length}</span>
              </button>
              {topicGroups.map((g) => (
                <button
                  key={g.topic}
                  onClick={() => setTopic(g.topic)}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors',
                    activeTopic === g.topic
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-border text-muted-foreground hover:bg-muted/50 hover:text-foreground',
                  )}
                >
                  {g.topic}
                  <span className="rounded-full bg-background/70 px-1.5 text-[10px]">{g.items.length}</span>
                </button>
              ))}
            </div>

            {/* 引用归因定位提示：从回答里的「文件:行号」链接跳转过来时显示 */}
            {fileParam && (
              <div
                className={cn(
                  'mb-4 flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-[12px]',
                  target ? 'border-primary/30 bg-primary/5 text-foreground' : 'border-warning/40 bg-warning/5 text-foreground',
                )}
              >
                <FileCode2 className="h-3.5 w-3.5 shrink-0 text-primary" />
                {target ? (
                  <span className="min-w-0 flex-1">
                    本次回答引用的依据：<span className="font-mono text-[11.5px]">{target.file}:{target.line}</span>
                    <span className="ml-1 text-muted-foreground">已为你置顶，下面是相邻代码</span>
                  </span>
                ) : (
                  <span className="min-w-0 flex-1">
                    回答引用的 <span className="font-mono text-[11.5px]">{fileParam}{lineParam ? `:${lineParam}` : ''}</span> 不在当前线索里，重新导入项目后可刷新。
                  </span>
                )}
                <button
                  onClick={clearLocate}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border bg-card px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
                >
                  <X className="h-3 w-3" /> 查看全部
                </button>
              </div>
            )}

            {visibleGroups.length === 0 ? (
              <WikiEmpty
                title={`主题「${activeTopic}」下暂无线索`}
                hint="换一个主题，或点击「全部主题」查看所有命中。"
              />
            ) : (
              <div className="space-y-4">
                {visibleGroups.map((g) => (
                  <div key={g.topic} className="overflow-hidden rounded-xl border bg-card">
                    <div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-4 py-2.5">
                      <Code2 className="h-3.5 w-3.5 text-primary" />
                      <h3 className="text-[14px] font-semibold">{g.topic}</h3>
                      <span className="text-[11px] text-muted-foreground">{g.items.length} 条命中</span>
                      <div className="ml-auto flex flex-wrap gap-1.5">
                        {Array.from(new Set(g.items.map((it) => it.term))).slice(0, 10).map((term) => (
                          <span
                            key={term}
                            className="rounded-md bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-primary"
                          >
                            {term}
                          </span>
                        ))}
                      </div>
                    </div>
                    <ul className="divide-y">
                      {(target
                        ? [...g.items].sort((a, b) => {
                            const ka = `${a.topic}|${a.file}|${a.line}`;
                            const kb = `${b.topic}|${b.file}|${b.line}`;
                            return (ka === target.key ? -1 : 0) + (kb === target.key ? 1 : 0);
                          })
                        : g.items
                      ).map((it, idx) => {
                        const itemKey = `${it.topic}|${it.file}|${it.line}`;
                        const isTarget = target?.key === itemKey;
                        const nearby = evidence
                          .filter((e) => normPath(e.file) === normPath(it.file) && e.line !== it.line)
                          .sort((a, b) => Math.abs(a.line - it.line) - Math.abs(b.line - it.line))
                          .slice(0, 4)
                          .sort((a, b) => a.line - b.line);
                        const open = expandedContext[itemKey] ?? isTarget;
                        return (
                        <li
                          key={`${it.file}-${it.line}-${it.term}-${idx}`}
                          ref={(el) => { if (isTarget) itemRefs.current[itemKey] = el; }}
                          className={cn('px-4 py-3 transition-colors', isTarget && 'bg-primary/[0.06] ring-1 ring-inset ring-primary/40')}
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground/80">
                              <FileCode2 className="h-3 w-3" />
                              {it.file}:{it.line}
                            </span>
                            {isTarget && (
                              <span className="rounded-md bg-primary px-1.5 py-0.5 text-[10px] font-medium text-primary-foreground">回答依据</span>
                            )}
                            <span className="rounded-md bg-violet-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-violet-700">
                              {it.term}
                            </span>
                            <span className="rounded-md bg-sky-500/10 px-1.5 py-0.5 text-[10px] text-sky-700">{moduleOf(it.file, modules)}</span>
                            <button
                              onClick={() => setExpandedContext((prev) => ({ ...prev, [itemKey]: !open }))}
                              className="ml-auto inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] text-muted-foreground transition-colors hover:text-foreground"
                            >
                              <ChevronDown className={cn('h-3 w-3 transition-transform', open && 'rotate-180')} />
                              {open ? '收起上下文' : '展开上下文'}
                            </button>
                          </div>
                          <pre className="mt-2 overflow-x-auto rounded-lg bg-muted/40 px-3 py-2 font-mono text-[11.5px] leading-5 text-foreground/85">
                            <code>{it.snippet}</code>
                          </pre>
                          {open && (
                            <div className="mt-2 rounded-lg border bg-background/60 p-2.5">
                              {it.context ? (
                                <pre className="overflow-x-auto font-mono text-[11px] leading-5 text-foreground/80"><code>{it.context}</code></pre>
                              ) : nearby.length > 0 ? (
                                <>
                                  <div className="mb-1 text-[10px] text-muted-foreground">同文件相邻命中</div>
                                  {nearby.map((n) => (
                                    <button
                                      key={`${n.file}-${n.line}-${n.term}`}
                                      onClick={() => navigate(`/projects/${code}/code?file=${encodeURIComponent(n.file)}&line=${n.line}`)}
                                      className="block w-full truncate rounded px-1 py-0.5 text-left font-mono text-[11px] text-foreground/75 transition-colors hover:bg-muted"
                                    >
                                      L{n.line} {n.snippet}
                                    </button>
                                  ))}
                                </>
                              ) : (
                                <div className="text-[11px] text-muted-foreground">这条线索在文件中没有其他相邻命中</div>
                              )}
                            </div>
                          )}
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            <button
                              onClick={() => copyText(`${itemKey}-path`, it.file)}
                              className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
                            >
                              {copied === `${itemKey}-path` ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                              复制路径
                            </button>
                            <button
                              onClick={() => copyText(`${itemKey}-pos`, `${it.file}:${it.line}`)}
                              className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
                            >
                              {copied === `${itemKey}-pos` ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                              复制位置
                            </button>
                            {canEdit() && (
                              <button
                                onClick={() => void deleteEvidence(it)}
                                className="ml-auto inline-flex items-center gap-1 rounded border border-destructive/30 px-1.5 py-0.5 text-[10px] text-destructive/80 transition-colors hover:bg-destructive/10 hover:text-destructive"
                              >
                                <Trash2 className="h-3 w-3" /> 删除
                              </button>
                            )}
                          </div>
                        </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </WikiSection>

      <WikiSection
        id="tables"
        title="识别数据表"
        hint={
          dataTables.length > 0
            ? `${dataTables.length} 张表 · ${dataTables.some((t) => t.source === 'db') ? '已连接代码数据库读取' : '由 Entity 注解 / 类名 / SQL 建表语句识别'}`
            : '暂未识别到数据表'
        }
        extra={
          <div className="flex flex-wrap gap-1.5">
            {isAdmin() && (
              <Button variant="outline" size="sm" className="h-7 gap-1 px-2 text-[11px]" onClick={() => openTableDialog()}>
                <Database className="h-3 w-3" /> 新增数据表
              </Button>
            )}
            <Button variant="outline" size="sm" className="h-7 gap-1 px-2 text-[11px]" onClick={openDbSyncDialog}>
              <RefreshCw className="h-3 w-3" /> 从数据库同步
            </Button>
          </div>
        }
      >
        {dataTables.length === 0 ? (
          <WikiEmpty
            title="还没有识别到数据表"
            hint="导入项目时会优先连接代码配置的数据库读取真实表；连接失败时回退按 @TableName 注解、Entity 类或 CREATE TABLE 语句识别。"
          />
        ) : (
          <Card className="overflow-x-auto p-0">
            <table className="w-full min-w-[560px] text-left">
              <thead className="border-b bg-muted/40 text-[11px] text-muted-foreground">
                <tr>
                  <th className="px-5 py-2.5 font-medium">表名</th>
                  <th className="px-4 py-2.5 font-medium">说明</th>
                  <th className="px-4 py-2.5 font-medium">来源</th>
                  <th className="px-4 py-2.5 font-medium">所属模块</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {dataTables.map((t) => (
                  <tr key={t.name} className="align-top transition-colors hover:bg-muted/20">
                    <td className="whitespace-nowrap px-5 py-3">
                      <button
                        onClick={() => openTableDialog(t.name)}
                        className="inline-flex items-center gap-1.5 font-mono text-[12px] font-medium text-primary transition-colors hover:underline"
                      >
                        <Database className="h-3 w-3 text-warning" /> {t.name}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-[13px] leading-6 text-muted-foreground">{t.desc || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-[11px] text-muted-foreground">
                      {t.source === 'db' ? '数据库' : t.source === 'sql' ? 'SQL 建表' : t.source === 'entity' ? '源码实体' : '人工登记'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-[12px]">{t.module || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
      </WikiSection>

      {/* 补充源码线索弹框（管理员） */}
      <Dialog open={evidenceEditing} onOpenChange={(v) => !v && setEvidenceEditing(false)}>
        <DialogContent className="flex max-h-[88vh] w-[94vw] max-w-xl flex-col gap-0 overflow-hidden rounded-2xl p-0">
          <DialogHeader className="shrink-0 border-b p-5 pb-4">
            <DialogTitle>补充源码线索</DialogTitle>
            <DialogDescription className="text-xs">手工补一条关键词命中证据，保存后同步到服务端并在全站刷新。</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium">主题</label>
                <Input value={evDraft.topic} onChange={(e) => setEvDraft({ ...evDraft, topic: e.target.value })} placeholder="如：国密 / 鉴权与安全" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">命中关键词</label>
                <Input value={evDraft.term} onChange={(e) => setEvDraft({ ...evDraft, term: e.target.value })} placeholder="如：SM4" />
              </div>
            </div>
            <div className="grid grid-cols-[1fr_100px] gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium">源码文件路径</label>
                <Input value={evDraft.file} onChange={(e) => setEvDraft({ ...evDraft, file: e.target.value })} placeholder="如：src/main/java/.../Xxx.java" className="font-mono text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">行号</label>
                <Input type="number" value={evDraft.line} onChange={(e) => setEvDraft({ ...evDraft, line: e.target.value })} className="text-xs" />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">代码片段</label>
              <textarea value={evDraft.snippet} onChange={(e) => setEvDraft({ ...evDraft, snippet: e.target.value })} rows={6} placeholder="命中行的源码片段" className="w-full rounded-md border bg-background px-2.5 py-2 font-mono text-xs" />
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t px-5 py-3">
            <Button variant="outline" size="sm" onClick={() => setEvidenceEditing(false)}>取消</Button>
            <Button size="sm" disabled={evidenceSaving || !evDraft.topic.trim() || !evDraft.file.trim()} onClick={() => void saveEvidence()}>
              {evidenceSaving ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null} 保存
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </WikiPage>
  );
}
