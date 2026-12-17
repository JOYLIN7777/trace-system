import { useEffect, useMemo, useRef } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Code2, Database, FileCode2, Search, X } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { WikiPage, WikiSection, WikiEmpty } from '@/components/wiki/WikiPage';
import { getProjectScope } from '@/lib/project';
import { cn } from '@/lib/utils';

/**
 * 源码线索：导入项目时扫描源码得到的关键词命中证据（国密 / 加密与签名 / 鉴权与安全 / 数据与中间件 / 外部集成）。
 * 支持 ?topic= 从知识助手或知识检索跳转过来直接定位某个主题；同时展示导入时从 Entity / SQL 识别的数据表。
 */
export default function ProjectCode() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const scope = useMemo(() => getProjectScope(code), [code]);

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
    { id: 'evidence', label: '关键词命中' },
    { id: 'tables', label: '识别数据表' },
  ];

  return (
    <WikiPage
      eyebrow="源码"
      title="源码线索"
      lead="导入项目时按主题扫描源码得到的关键词命中证据：国密、加密与签名、鉴权与安全、数据与中间件、外部集成。回答“项目是否涉及某项技术”时，这里是可以逐条核对到文件与行号的依据。"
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
        id="evidence"
        title="关键词命中"
        hint={evidence.length > 0 ? `${evidence.length} 条 · 点击主题筛选` : '暂未扫描到源码线索'}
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
                    已定位到源码线索：<span className="font-mono text-[11.5px]">{target.file}:{target.line}</span>
                    <span className="ml-1 text-muted-foreground">（主题：{target.topic}）</span>
                  </span>
                ) : (
                  <span className="min-w-0 flex-1">
                    未在当前项目源码线索中定位到 <span className="font-mono text-[11.5px]">{fileParam}{lineParam ? `:${lineParam}` : ''}</span>
                    ：该文件可能未命中关键词扫描，或项目需要重新导入以刷新源码线索。
                  </span>
                )}
                <button
                  onClick={clearLocate}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border bg-card px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
                >
                  <X className="h-3 w-3" /> 清除定位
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
                      {g.items.map((it, idx) => {
                        const itemKey = `${it.topic}|${it.file}|${it.line}`;
                        const isTarget = target?.key === itemKey;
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
                              <span className="rounded-md bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">当前定位</span>
                            )}
                            <span className="rounded-md bg-violet-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-violet-700">
                              {it.term}
                            </span>
                          </div>
                          <pre className="mt-2 overflow-x-auto rounded-lg bg-muted/40 px-3 py-2 font-mono text-[11.5px] leading-5 text-foreground/85">
                            <code>{it.snippet}</code>
                          </pre>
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
                      <span className="inline-flex items-center gap-1.5 font-mono text-[12px] font-medium text-foreground">
                        <Database className="h-3 w-3 text-warning" /> {t.name}
                      </span>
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
    </WikiPage>
  );
}
