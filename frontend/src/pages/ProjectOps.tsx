import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Database, Rocket, Activity, ChevronRight } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import { RunbookContent } from '@/components/features/RunbookContent';
import { MarkdownLite } from '@/components/features/MarkdownLite';
import { WikiPage } from '@/components/wiki/WikiPage';
import { getProjectScope } from '@/lib/project';
import { cn, relativeTime } from '@/lib/utils';
import type { OpsRunbook } from '@/types';

const categoryIcon = { 部署: Rocket, 监控: Activity, 故障: AlertTriangle, 备份: Database } as const;
const severityVariant: Record<OpsRunbook['severity'], 'destructive' | 'warning' | 'secondary'> = {
  高: 'destructive', 中: 'warning', 低: 'secondary',
};
const CATEGORIES = ['部署', '监控', '故障', '备份'];

/** 运维手册页：按分类筛选 + 点击查看完整手册（?open=手册ID 自动打开） */
export default function ProjectOps() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const scope = useMemo(() => getProjectScope(code), [code]);
  const [cat, setCat] = useState('all');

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
    ? scope.runbooks.find((r) => String(r.id) === open || r.title === open) ?? null
    : null;

  const list = scope.runbooks.filter((r) => cat === 'all' || r.category === cat);

  return (
    <WikiPage
      eyebrow="运维"
      title="运维手册"
      lead="部署发布、监控告警、故障处理、备份恢复的操作步骤与注意事项。出问题时先来这里按手册操作。"
      meta={<span>共 {scope.runbooks.length} 篇手册</span>}
    >
      <div className="flex flex-wrap gap-1.5">
        {['all', ...CATEGORIES].map((c) => (
          <button
            key={c}
            onClick={() => setCat(c)}
            className={cn(
              'rounded-full px-3 py-1 text-xs transition-colors',
              cat === c ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-accent hover:text-foreground',
            )}
          >
            {c === 'all' ? `全部 ${scope.runbooks.length}` : c}
          </button>
        ))}
      </div>

      {list.length === 0 ? (
        <Card className="p-10 text-center text-sm text-muted-foreground">该分类下暂无手册</Card>
      ) : (
        <div className="space-y-3">
          {list.map((r) => {
            const Icon = categoryIcon[r.category];
            return (
              <button
                key={r.id}
                onClick={() => setSearchParams({ open: String(r.id) })}
                className="group block w-full rounded-xl border bg-card p-4 text-left transition-all hover:border-primary/40 hover:shadow-card sm:p-5"
              >
                <div className="flex items-start gap-3.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted">
                    <Icon className="h-4 w-4 text-muted-foreground" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[15px] font-semibold leading-6">{r.title}</h2>
                      <Badge variant="outline" className="text-[10px] font-normal">{r.category}</Badge>
                      <Badge variant={severityVariant[r.severity]} className="text-[10px]">严重度 {r.severity}</Badge>
                    </div>
                    {/* 预览按 Markdown 格式化渲染（标题/列表/粗体/表格），超出高度裁切并渐隐，避免把 ###、** 这类原始语法直接露出来 */}
                    <div className="relative mt-2 max-h-[76px] overflow-hidden text-[13px] leading-6 text-muted-foreground">
                      <div className="pointer-events-none">
                        <MarkdownLite text={r.content} className="space-y-1 text-[13px] leading-6 text-muted-foreground" />
                      </div>
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-card to-transparent" />
                    </div>
                    <div className="mt-2 text-[11px] text-muted-foreground">
                      负责人 {r.owner} · 更新于 {relativeTime(r.updatedAt)}
                    </div>
                  </div>
                  <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground/40 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                </div>
              </button>
            );
          })}
        </div>
      )}

      <Dialog open={!!target} onOpenChange={(v) => { if (!v) setSearchParams({}); }}>
        <DialogContent className="flex max-h-[88vh] w-[94vw] max-w-2xl flex-col gap-0 overflow-hidden rounded-2xl p-0">
          <DialogHeader className="shrink-0 border-b p-5 pb-4">
            <div className="mb-1.5 flex gap-2">
              {target && <Badge variant="outline">{target.category}</Badge>}
              {target && <Badge variant={severityVariant[target.severity]}>严重度 {target.severity}</Badge>}
            </div>
            <DialogTitle>{target?.title}</DialogTitle>
            <DialogDescription>负责人 {target?.owner}</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5">
            <RunbookContent content={target?.content ?? ''} />
          </div>
        </DialogContent>
      </Dialog>
    </WikiPage>
  );
}
