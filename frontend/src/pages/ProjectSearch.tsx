import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Search, GitCommitHorizontal, Network, BookOpenText, Boxes, Layers,
  Tag, Database, Workflow, FolderKanban, ArrowRight, Lightbulb,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Highlight } from '@/components/common/Highlight';
import { getProjectScope } from '@/lib/project';
import { traceQuestion, KNOWLEDGE_TYPE_META, type KnowledgeType, type SearchHit } from '@/lib/knowledge';
import { cn } from '@/lib/utils';

const TYPE_ICON: Record<KnowledgeType, typeof Search> = {
  interface: Network,
  change: GitCommitHorizontal,
  term: Tag,
  module: Boxes,
  adr: Layers,
  runbook: BookOpenText,
  field: Database,
  flow: Workflow,
  project: FolderKanban,
};

const EXAMPLES = [
  '上下文压缩为什么每轮触发',
  '输入框光标乱跳',
  '权限治理改了什么',
  '流式问答怎么降级',
  '回滚怎么做',
  'RRF 是什么',
];

/** 问题搜索页：输入问题 → 结论（之前是否改过）+ 分组结果，点结果直达对应档案页并打开详情 */
export default function ProjectSearch() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const scope = useMemo(() => getProjectScope(code), [code]);

  const q = searchParams.get('q') ?? '';
  const [qInput, setQInput] = useState(q);
  useEffect(() => {
    setQInput(q);
  }, [q]);

  const result = useMemo(() => traceQuestion(q, scope?.project.projectCode ?? ''), [q, scope?.project.projectCode]);
  const hasQuery = q.trim().length > 0;

  if (!scope || !code) {
    return (
      <Card className="flex flex-col items-center justify-center gap-3 p-12 text-center">
        <div className="text-base font-semibold">项目不存在或已下线</div>
        <Button variant="outline" size="sm" className="gap-1" onClick={() => navigate('/')}>
          <ArrowRight className="h-3.5 w-3.5" /> 返回项目列表
        </Button>
      </Card>
    );
  }

  const base = `/projects/${code}`;

  function submit(value: string) {
    const v = value.trim();
    setSearchParams(v ? { q: v } : {});
  }

  /** 命中 → 跳到对应档案页并带上 ?open= 自动打开详情；术语/ADR → 回导读页对应区块 */
  function openHit(hit: SearchHit) {
    if (hit.type === 'change') navigate(`${base}/changes?open=${encodeURIComponent(hit.code)}`);
    else if (hit.type === 'interface') navigate(`${base}/interfaces?open=${encodeURIComponent(hit.code)}`);
    else if (hit.type === 'runbook') navigate(`${base}/ops?open=${encodeURIComponent(hit.code.replace('RUNBOOK-', ''))}`);
    else if (hit.type === 'field') navigate(`${base}/interfaces?open=API-CHAT-001`);
    else if (hit.type === 'term') navigate(`${base}/glossary`);
    else if (hit.type === 'adr') navigate(`${base}/adr`);
    else navigate(base);
  }

  return (
    <div className="space-y-5">
      {/* 页面标题 + 搜索框 */}
      <div className="mb-8 border-b pb-6">
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">工具</div>
        <h1 className="text-[26px] font-bold leading-tight tracking-tight sm:text-[30px]">问题搜索</h1>
        <p className="mt-3 max-w-3xl text-[15px] leading-7 text-muted-foreground">
          输入一个业务问题、报错现象或功能名，先看它之前是否改过、最近一次谁改的，再看相关的接口、链路与术语。
        </p>
        <form
          className="mt-4 flex max-w-2xl items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit(qInput);
          }}
        >
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
              placeholder="例如：上下文压缩为什么每轮触发"
              className="h-10 rounded-lg pl-9 text-sm"
              autoFocus
            />
          </div>
          <Button type="submit" className="h-10 shrink-0 rounded-lg px-4 text-sm">搜索</Button>
        </form>
      </div>

      {!hasQuery ? (
        <div className="space-y-4">
          <Card className="p-5">
            <div className="flex items-start gap-2.5">
              <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">怎么问效果最好</div>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  直接用你脑子里的疑问句或现象来问（功能名、接口名、报错现象、术语都可以）。结果会先给结论（是否改过/最近一次），再按「相关变更 / 相关接口与链路 / 术语与决策 / 运维」分组罗列，点任意一条直达详情。
                </p>
              </div>
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="text-sm font-semibold">示例问题</h2>
            <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
              {EXAMPLES.map((ex, i) => (
                <button
                  key={ex}
                  onClick={() => submit(ex)}
                  className="flex items-start gap-2 rounded-md border bg-muted/20 px-3 py-2 text-left text-xs leading-relaxed transition-colors hover:border-primary/40 hover:bg-accent/40"
                >
                  <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary">
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1">{ex}</span>
                </button>
              ))}
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="text-sm font-semibold">从真实问题开始（新人自测题）</h2>
            <p className="mt-1 text-xs text-muted-foreground">点问题直接搜索，看答案是否和你的理解一致。</p>
            <ol className="mt-2.5 space-y-2">
              {scope.selfChecks.map((item, idx) => (
                <li key={item.id}>
                  <button
                    onClick={() => submit(item.question)}
                    className="flex w-full items-start gap-2.5 rounded-md border bg-muted/20 px-3 py-2 text-left text-xs leading-relaxed transition-colors hover:border-primary/40 hover:bg-accent/40"
                  >
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary">
                      {idx + 1}
                    </span>
                    <span className="min-w-0 flex-1">{item.question}</span>
                    <Search className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  </button>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      ) : (
        <>
          {/* 结论卡 */}
          <Card className={cn('p-4', result.hasChanges ? 'border-primary/30 bg-primary/5' : 'bg-muted/20')}>
            <div className="flex items-start gap-3">
              <div
                className={cn(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-md',
                  result.hasChanges ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
                )}
              >
                {result.hasChanges ? <GitCommitHorizontal className="h-4 w-4" /> : <Search className="h-4 w-4" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">追溯结论</span>
                  {result.hasChanges ? (
                    <Badge variant="default" className="text-[10px]">之前改过</Badge>
                  ) : (
                    <Badge variant="secondary" className="text-[10px]">未找到相关变更</Badge>
                  )}
                  <span className="text-[11px] text-muted-foreground">
                    命中 {result.groups.reduce((s, g) => s + g.hits.length, 0)} 条 · 本地检索（未接大模型）
                  </span>
                </div>
                <p className="mt-1.5 text-sm leading-relaxed">{result.verdict}</p>
                {result.latestChange && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-md border bg-card px-3 py-2">
                    <span className="font-mono text-xs font-medium text-primary">{result.latestChange.changeNo}</span>
                    <span className="min-w-0 flex-1 truncate text-xs">{result.latestChange.summary}</span>
                    <span className="shrink-0 text-[11px] text-muted-foreground">{result.latestChange.author} · {result.latestChange.date}</span>
                    <button
                      onClick={() => navigate(`${base}/changes?open=${encodeURIComponent(result.latestChange!.changeNo)}`)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground hover:bg-primary/90"
                    >
                      查看这次变更 <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </Card>

          {result.groups.length === 0 ? (
            <Card className="p-8 text-center text-sm text-muted-foreground">
              没有找到与「{q}」相关的变更或业务档案，换个更具体的词试试（接口名/功能名/报错现象/术语）。
            </Card>
          ) : (
            <div className="space-y-3">
              {result.groups.map((group) => {
                const Icon = TYPE_ICON[group.type];
                const meta = KNOWLEDGE_TYPE_META[group.type];
                return (
                  <Card key={group.type} className="p-4">
                    <div className="flex items-center gap-2">
                      <div className={cn('flex h-6 w-6 items-center justify-center rounded-md', meta.badge)}>
                        <Icon className="h-3.5 w-3.5" />
                      </div>
                      <h3 className="text-sm font-semibold">
                        {group.type === 'change' ? '是否改过 · 相关变更记录' : `相关业务逻辑 · ${group.label}`}
                      </h3>
                      <Badge variant="secondary" className="text-[10px]">{group.hits.length}条</Badge>
                    </div>
                    <div className="mt-2.5 space-y-1">
                      {group.hits.map((hit) => (
                        <button
                          key={hit.key}
                          onClick={() => openHit(hit)}
                          className="group flex w-full items-start gap-3 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-accent/60"
                        >
                          <span className={cn('mt-0.5 shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium', meta.badge)}>
                            {hit.code}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-xs font-medium leading-relaxed">
                              <Highlight text={hit.title} terms={hit.matched} />
                            </span>
                            <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                              <Highlight text={hit.subtitle} terms={hit.matched} />
                            </span>
                            <span className="mt-0.5 block line-clamp-2 text-[11px] leading-relaxed text-muted-foreground/90">
                              <Highlight text={hit.snippet} terms={hit.matched} />
                            </span>
                          </span>
                          <ArrowRight className="mt-1 h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                        </button>
                      ))}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
