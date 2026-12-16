import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Search, ChevronRight } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { InterfaceDetail } from '@/components/features/InterfaceDetail';
import { WikiPage } from '@/components/wiki/WikiPage';
import { getProjectScope } from '@/lib/project';
import { cn } from '@/lib/utils';

const methodColor: Record<string, string> = {
  GET: 'text-emerald-700 bg-emerald-500/10', POST: 'text-primary bg-primary/10',
  PUT: 'text-amber-700 bg-amber-500/10', DELETE: 'text-destructive bg-destructive/10',
  PATCH: 'text-amber-700 bg-amber-500/10',
};

/** 接口档案页：按模块筛选 + 搜索 + 点击查看接口详情（?open=接口ID 自动打开） */
export default function ProjectInterfaces() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const scope = useMemo(() => getProjectScope(code), [code]);
  const [kw, setKw] = useState('');
  /** 模块筛选：支持从架构图等处带 ?module=xxx 进入，直接过滤到对应模块 */
  const [mod, setMod] = useState(() => searchParams.get('module') ?? 'all');
  const [limit, setLimit] = useState(40);

  /** 模块下拉：按接口数从多到少排列，同时显示每个模块的接口数 */
  const moduleCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of scope?.interfaces ?? []) m.set(a.module, (m.get(a.module) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [scope]);
  const modules = useMemo(() => moduleCounts.map(([name]) => name), [moduleCounts]);

  useEffect(() => {
    const m = searchParams.get('module');
    if (m !== null) setMod(m);
  }, [searchParams]);

  useEffect(() => {
    setLimit(40);
  }, [kw, mod]);

  if (!scope || !code) {
    return (
      <Card className="p-10 text-center text-sm text-muted-foreground">
        项目不存在或已下线
        <button onClick={() => navigate('/')} className="ml-2 text-primary hover:underline">返回项目列表</button>
      </Card>
    );
  }

  const open = searchParams.get('open') ?? '';
  const target = open
    ? scope.interfaces.find((a) => a.interfaceId === open || String(a.id) === open) ?? null
    : null;

  /** URL 里带了不存在的模块名时回退到"全部"，避免空列表 */
  const effectiveMod = mod === 'all' || modules.includes(mod) ? mod : 'all';

  const q = kw.trim().toLowerCase();
  const list = scope.interfaces.filter((a) => {
    const hay = `${a.interfaceId}${a.name}${a.path}${a.summary}${a.detailRules}${a.module}${a.owner}${a.relatedTables.join(' ')}`.toLowerCase();
    return (!q || hay.includes(q)) && (effectiveMod === 'all' || a.module === effectiveMod);
  });

  const selectMod = (m: string) => {
    setMod(m);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (m === 'all') next.delete('module');
        else next.set('module', m);
        return next;
      },
      { replace: true },
    );
  };

  return (
    <WikiPage
      eyebrow="业务"
      title="接口档案"
      lead="每个接口记录：干什么、业务规则、调用了谁/被谁调用、关联数据表、字段字典。点任意一条打开详情抽屉。"
      meta={
        <>
          <span>共 {scope.interfaces.length} 个接口</span>
          <span>{modules.length} 个模块</span>
        </>
      }
    >
      {/* 筛选 */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:gap-3">
        <div className="relative sm:w-80">
          <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={kw}
            onChange={(e) => setKw(e.target.value)}
            placeholder="搜接口名、ID、路径、规则…"
            className="h-9 rounded-lg pl-8 text-[13px]"
          />
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 text-xs text-muted-foreground">模块</span>
          <Select
            value={effectiveMod}
            onChange={(e) => selectMod(e.target.value)}
            aria-label="按模块筛选"
            className="h-9 min-w-[200px] max-w-full text-[13px]"
          >
            <option value="all">全部模块（{scope.interfaces.length}）</option>
            {moduleCounts.map(([name, count]) => (
              <option key={name} value={name}>{name}（{count}）</option>
            ))}
          </Select>
          {effectiveMod !== 'all' && (
            <button
              onClick={() => selectMod('all')}
              className="shrink-0 text-xs text-muted-foreground transition-colors hover:text-primary"
            >
              清除
            </button>
          )}
        </div>
      </div>

      <div className="text-xs text-muted-foreground">
        匹配 {list.length} 个接口 · 已显示 {Math.min(limit, list.length)} 个
      </div>

      {/* 列表 */}
      {list.length === 0 ? (
        <Card className="p-10 text-center text-sm text-muted-foreground">没有匹配的接口，换个关键词试试</Card>
      ) : (
        <Card className="divide-y overflow-hidden rounded-xl p-0">
          {list.slice(0, limit).map((a) => (
            <button
              key={a.id}
              onClick={() =>
                setSearchParams((prev) => {
                  const next = new URLSearchParams(prev);
                  next.set('open', a.interfaceId);
                  // 从列表重新打开接口时回到默认页签（业务说明）
                  next.delete('tab');
                  return next;
                })
              }
              className="group flex w-full items-start gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-muted/30"
            >
              <span className={cn('mt-0.5 w-[46px] shrink-0 rounded-md py-0.5 text-center font-mono text-[10px] font-bold', methodColor[a.method])}>
                {a.method}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-[14px] font-medium">{a.name}</span>
                  <span className="font-mono text-[11px] text-muted-foreground">{a.interfaceId}</span>
                  <Badge variant="outline" className="text-[10px] font-normal">{a.module}</Badge>
                </span>
                <span className="mt-1 block truncate font-mono text-[11px] text-muted-foreground">{a.path}</span>
                <span className="mt-1 block text-[13px] leading-5 text-muted-foreground">{a.summary}</span>
              </span>
              <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground/40 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
            </button>
          ))}
          {list.length > limit && (
            <div className="flex items-center justify-center gap-3 px-4 py-3">
              <button
                onClick={() => setLimit((n) => n + 40)}
                className="rounded-full border bg-card px-4 py-1.5 text-xs font-medium text-primary transition-colors hover:border-primary/40 hover:bg-primary/5"
              >
                加载更多（剩余 {list.length - limit} 个）
              </button>
              <button
                onClick={() => setLimit(list.length)}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                全部展开
              </button>
            </div>
          )}
        </Card>
      )}

      <InterfaceDetail
        record={target}
        projectCode={code}
        fieldDict={target?.fields ?? []}
        open={!!target}
        onOpenChange={(v) => {
          if (!v) {
            setSearchParams((prev) => {
              const next = new URLSearchParams(prev);
              next.delete('open');
              next.delete('tab');
              return next;
            });
          }
        }}
      />
    </WikiPage>
  );
}
