import { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, Database, Boxes, GitBranch, Globe } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { WikiPage, WikiSection, WikiEmpty } from '@/components/wiki/WikiPage';
import { getProjectScope, DEFAULT_PROJECT_CODE } from '@/lib/project';
import { cn } from '@/lib/utils';

/** 系统架构：核心链路 + 技术分层 + 架构决策 + 前端页面 + 模块地图 + 数据表，用右侧目录快速跳转 */
export default function ProjectArchitecture() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const scope = useMemo(() => getProjectScope(code), [code]);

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

  /** 技术分层：内置样例用预置分层；自建/导入项目按项目自身的档案字段生成 */
  const isDefault = code === DEFAULT_PROJECT_CODE;
  const deps = project.dependencies ?? [];
  const layers: Array<{ label: string; value: string }> = isDefault
    ? [
        { label: '前端', value: 'React 18 · Ant Design · Vite' },
        { label: '后端', value: 'Spring Boot 3.4.5 · Java 17 · Spring AI 1.0.x' },
        { label: '检索与存储', value: 'Elasticsearch 8.13（文本 + 1024维向量）· PostgreSQL 16 · Redis 7' },
        { label: '模型与解析', value: 'DashScope 通义千问 qwen-plus（对话）+ text-embedding-v3（向量）· Apache Tika 3.2 / POI 5.4' },
      ]
    : [
        { label: '技术栈', value: project.techStack.length > 0 ? project.techStack.join(' · ') : '未填写' },
        { label: '外部依赖', value: deps.length > 0 ? deps.join(' · ') : '未填写' },
        { label: '访问入口', value: project.accessEntry || '未填写' },
      ];

  const toc = [
    { id: 'chains', label: '核心链路' },
    { id: 'layers', label: '技术分层' },
    { id: 'adrs', label: '架构决策' },
    { id: 'frontend', label: '前端页面' },
    { id: 'modules', label: '模块地图' },
    { id: 'tables', label: '数据表' },
  ];

  return (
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
        </>
      }
      toc={toc}
    >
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
              <article key={a.code} className="rounded-xl border bg-card p-4 sm:p-5">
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
            {frontendPages.map((pg) => (
              <div key={pg.path} className="rounded-xl border bg-card p-4">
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
                            onClick={() => navigate(`${base}/interfaces?open=${encodeURIComponent(a.interfaceId!)}`)}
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
                        onClick={() => navigate(`${base}/interfaces?open=${encodeURIComponent(a.interfaceId)}`)}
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
      <WikiSection id="tables" title="数据表" hint={`${tables.length} 张表 · 由接口档案的"关联数据表"汇总而来`}>
        {tables.length === 0 ? (
          <WikiEmpty
            title="还没有登记数据表"
            hint="数据表清单目前来自内置样例项目；自建项目可先在接口档案里登记关联数据表，后续接入服务端后自动汇总。"
          />
        ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[640px] text-left">
            <thead className="border-b bg-muted/40 text-[11px] text-muted-foreground">
              <tr>
                <th className="px-5 py-2.5 font-medium">表名</th>
                <th className="px-4 py-2.5 font-medium">说明</th>
                <th className="px-4 py-2.5 font-medium">所属模块</th>
                <th className="px-4 py-2.5 font-medium">关联接口</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {tables.map((t) => {
                const related = interfaces.filter((a) => a.relatedTables.includes(t.name));
                return (
                  <tr key={t.name} className="align-top transition-colors hover:bg-muted/20">
                    <td className="whitespace-nowrap px-5 py-3">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[12px] font-medium text-foreground">
                        <Database className="h-3 w-3 text-warning" /> {t.name}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[13px] leading-6 text-muted-foreground">{t.desc}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-[12px]">{t.module}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {related.map((a) => (
                          <button
                            key={a.interfaceId}
                            onClick={() => navigate(`${base}/interfaces?open=${encodeURIComponent(a.interfaceId)}`)}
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
    </WikiPage>
  );
}
