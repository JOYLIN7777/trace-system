import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Search, ChevronRight, AlertTriangle } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ChangeDetail } from '@/components/features/ChangeDetail';
import { WikiPage } from '@/components/wiki/WikiPage';
import { getProjectScope } from '@/lib/project';
import { cn, formatDateTime } from '@/lib/utils';
import type { ChangeStatus, ChangeType } from '@/types';

const typeVariant: Record<ChangeType, 'default' | 'success' | 'warning' | 'destructive' | 'secondary'> = {
  新增: 'success', 修改: 'default', 删除: 'destructive', 修复: 'warning', 重构: 'secondary', 配置: 'secondary',
};
const statusVariant: Record<ChangeStatus, 'success' | 'warning' | 'default' | 'secondary'> = {
  已发布: 'success', 待评审: 'warning', 草稿: 'secondary', 废弃: 'default',
};

/** 变更记录页：按类型筛选 + 搜索 + 点击查看变更详情与代码对比（?open=变更编号 自动打开） */
export default function ProjectChanges() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [version, setVersion] = useState(0);
  const scope = useMemo(() => getProjectScope(code), [code, version]);
  const [kw, setKw] = useState('');
  const [type, setType] = useState('all');
  const [limit, setLimit] = useState(30);

  // 筛选条件变化时重置分页
  useEffect(() => {
    setLimit(30);
  }, [kw, type]);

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
    ? scope.changes.find((c) => c.changeNo === open || String(c.id) === open) ?? null
    : null;

  const types = Array.from(new Set(scope.changes.map((c) => c.changeType)));
  const q = kw.trim().toLowerCase();
  const list = [...scope.changes]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .filter((c) => {
      const hay = `${c.changeNo}${c.summary}${c.reason}${c.notes ?? ''}${c.source}${c.requester}${c.author}${c.commitHash}${c.affectedApis.join(' ')}`.toLowerCase();
      return (!q || hay.includes(q)) && (type === 'all' || c.changeType === type);
    });

  return (
    <WikiPage
      eyebrow="业务"
      title="变更记录"
      lead="每条变更都记下：为什么改、谁提出的、谁改的、改了哪些接口和页面、commit 锚点、代码对比、注意事项与踩过的坑。"
      meta={
        <>
          <span>共 {scope.changes.length} 条变更</span>
          <span>按时间倒序</span>
        </>
      }
    >
      {/* 筛选 */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative sm:w-72">
          <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={kw}
            onChange={(e) => setKw(e.target.value)}
            placeholder="搜编号、标题、原因、责任人…"
            className="h-9 rounded-lg pl-8 text-[13px]"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            onClick={() => setType('all')}
            className={cn(
              'rounded-full px-3 py-1 text-xs transition-colors',
              type === 'all' ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-accent hover:text-foreground',
            )}
          >
            全部 {scope.changes.length}
          </button>
          {types.map((t) => (
            <button
              key={t}
              onClick={() => setType(t)}
              className={cn(
                'rounded-full px-3 py-1 text-xs transition-colors',
                type === t ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      <div className="text-xs text-muted-foreground">
        匹配 {list.length} 条 · 已显示 {Math.min(limit, list.length)} 条（按时间倒序）
      </div>

      {/* 列表 */}
      {list.length === 0 ? (
        <Card className="p-10 text-center text-sm text-muted-foreground">没有匹配的变更，换个关键词试试</Card>
      ) : (
        <div className="space-y-3">
          {list.slice(0, limit).map((c) => (
            <button
              key={c.id}
              onClick={() =>
                setSearchParams((prev) => {
                  const next = new URLSearchParams(prev);
                  next.set('open', c.changeNo);
                  // 从列表重新打开变更时回到默认页签（追溯信息）
                  next.delete('tab');
                  return next;
                })
              }
              className="group block w-full rounded-xl border bg-card p-4 text-left transition-all hover:border-primary/40 hover:shadow-card sm:p-5"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-primary/10 px-2 py-0.5 font-mono text-[11px] font-medium text-primary">{c.changeNo}</span>
                <Badge variant={typeVariant[c.changeType]} className="text-[10px]">{c.changeType}</Badge>
                <Badge variant={statusVariant[c.status]} className="text-[10px]">{c.status}</Badge>
                {c.breaking && (
                  <Badge variant="destructive" className="gap-1 text-[10px]">
                    <AlertTriangle className="h-2.5 w-2.5" /> 破坏性
                  </Badge>
                )}
                <span className="ml-auto hidden text-[11px] text-muted-foreground sm:block">{formatDateTime(c.createdAt)}</span>
              </div>

              <h2 className="mt-2.5 text-[15px] font-semibold leading-6">{c.summary}</h2>
              <p className="mt-1.5 text-[13px] leading-6 text-muted-foreground">{c.reason}</p>

              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t pt-3 text-[11px] text-muted-foreground">
                <span>提出人：{c.requester}</span>
                <span>改动人：{c.author}</span>
                <span>评审人：{c.reviewer || '待指定'}</span>
                <span className="font-mono">commit {c.commitHash}</span>
                <span className="font-mono">分支 {c.branch}</span>
                <span className="ml-auto inline-flex items-center gap-1 font-medium text-primary opacity-0 transition-opacity group-hover:opacity-100">
                  查看详情 <ChevronRight className="h-3 w-3" />
                </span>
              </div>
            </button>
          ))}
          {list.length > limit && (
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                onClick={() => setLimit((n) => n + 30)}
                className="rounded-full border bg-card px-4 py-1.5 text-xs font-medium text-primary transition-colors hover:border-primary/40 hover:bg-primary/5"
              >
                加载更多（剩余 {list.length - limit} 条）
              </button>
              <button
                onClick={() => setLimit(list.length)}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                全部展开
              </button>
            </div>
          )}
        </div>
      )}

      <ChangeDetail
        record={target}
        projectCode={code}
        onDiffSaved={() => setVersion((v) => v + 1)}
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
