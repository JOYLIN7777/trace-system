import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  AlertTriangle, ArrowRight, CheckCircle2, Info, Loader2, RefreshCw, ShieldCheck, Sparkles, Wand2,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { WikiPage, WikiSection, WikiEmpty } from '@/components/wiki/WikiPage';
import { isAdmin } from '@/lib/auth';
import { getProjectScope } from '@/lib/project';
import { openInterfaceDialog, parseInterfaceLink } from '@/lib/interfaceDialog';
import { openChangeDialog } from '@/lib/changeDialog';
import { PROJECTS_CHANGED_EVENT } from '@/lib/projectStore';
import { runInspection, type InspectionFinding } from '@/lib/knowledge';
import {
  applyInspectionFixes, planInspectionFixes, type FixKind, type FixPreviewItem,
} from '@/lib/inspectionFix';
import { cn } from '@/lib/utils';

/** 档案巡检独立页面：体检结果 + 去处理 + 管理员一键补齐（写入档案并落库回读） */
export default function ProjectInspect() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const scope = useMemo(() => getProjectScope(code), [code]);
  const [findings, setFindings] = useState<InspectionFinding[]>([]);
  const [plan, setPlan] = useState<FixPreviewItem[]>([]);
  const [selected, setSelected] = useState<Set<FixKind>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [applying, setApplying] = useState(false);
  const [tick, setTick] = useState(0);
  const admin = isAdmin();

  const reload = useCallback(() => {
    if (!code) return;
    setFindings(runInspection(code));
    const p = planInspectionFixes(code);
    setPlan(p);
    setSelected(new Set(p.map((x) => x.kind)));
    setConfirming(false);
    setTick((t) => t + 1);
  }, [code]);

  useEffect(() => {
    reload();
    const onChanged = () => reload();
    window.addEventListener(PROJECTS_CHANGED_EVENT, onChanged);
    window.addEventListener('focus', onChanged);
    return () => {
      window.removeEventListener(PROJECTS_CHANGED_EVENT, onChanged);
      window.removeEventListener('focus', onChanged);
    };
  }, [reload]);

  if (!admin) {
    return (
      <Card className="mx-auto mt-10 flex max-w-md flex-col items-center justify-center gap-3 p-10 text-center">
        <div className="text-base font-semibold">档案巡检仅管理员可用</div>
        <p className="text-sm text-muted-foreground">当前账号为普通用户，如需体检档案请联系管理员。</p>
        <Button variant="outline" size="sm" className="gap-1" onClick={() => navigate(code ? `/projects/${code}` : '/')}>
          <ArrowRight className="h-3.5 w-3.5" /> 返回项目概览
        </Button>
      </Card>
    );
  }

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

  const { project } = scope;
  const warnCount = findings.filter((f) => f.level === 'warn').length;
  const infoCount = findings.filter((f) => f.level === 'info').length;
  const fixableKinds = new Set(findings.filter((f) => f.fix).map((f) => f.fix as FixKind));
  const fixablePlan = plan.filter((p) => fixableKinds.has(p.kind));
  const fixableFindings = findings.filter((f) => f.fix && plan.some((p) => p.kind === f.fix)).length;

  const categories: string[] = [];
  for (const f of findings) {
    if (!categories.includes(f.category)) categories.push(f.category);
  }

  const selectedKinds = fixablePlan.filter((p) => selected.has(p.kind)).map((p) => p.kind);

  function toggle(kind: FixKind) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
    setConfirming(false);
  }

  async function runFix() {
    if (applying || selectedKinds.length === 0) return;
    setApplying(true);
    try {
      const r = await applyInspectionFixes(code!, selectedKinds);
      if (r.applied.length === 0) {
        toast.info(r.message);
      } else if (r.synced) {
        toast.success(r.message);
      } else {
        toast.warning(r.message, { description: '已保存在本机浏览器，后端恢复后会自动重试同步' });
      }
      reload();
    } catch (e) {
      toast.error(`补齐失败：${(e as Error).message}`);
    } finally {
      setApplying(false);
    }
  }

  return (
    <WikiPage
      eyebrow="运维"
      title="档案巡检"
      lead="检查接口、变更、字段字典、业务链路、术语、启动步骤与自测题的完整度，点击缺口直达对应页面处理。"
      meta={
        <>
          <span>项目：{project.projectName}</span>
          <span>发现 {findings.length} 项待完善</span>
          <span className="text-warning">{warnCount} 项需关注</span>
          <span>{infoCount} 项提示</span>
          <span>{fixableFindings} 项可自动补齐</span>
        </>
      }
      toc={[
        { id: 'overview', label: '体检概览' },
        { id: 'findings', label: '待处理缺口' },
        { id: 'fix', label: '一键补齐' },
      ]}
    >
      {/* 体检概览 */}
      <WikiSection id="overview" title="体检概览" hint="按分类统计当前项目的档案缺口">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border bg-card p-4">
            <div className="text-[11px] text-muted-foreground">待完善总数</div>
            <div className="mt-1 text-[22px] font-bold tabular-nums">{findings.length}</div>
            <div className="mt-1 text-[11px] text-muted-foreground">需关注 {warnCount} · 提示 {infoCount}</div>
          </div>
          <div className="rounded-xl border bg-card p-4">
            <div className="text-[11px] text-muted-foreground">可一键补齐</div>
            <div className="mt-1 text-[22px] font-bold tabular-nums text-primary">{fixableFindings}</div>
            <div className="mt-1 text-[11px] text-muted-foreground">{fixablePlan.length} 类草稿可生成</div>
          </div>
          <div className="rounded-xl border bg-card p-4">
            <div className="text-[11px] text-muted-foreground">接口 / 变更</div>
            <div className="mt-1 text-[22px] font-bold tabular-nums">
              {scope.interfaces.length}<span className="mx-1 text-[13px] font-normal text-muted-foreground">/</span>{scope.changes.length}
            </div>
            <div className="mt-1 text-[11px] text-muted-foreground">字段字典 {scope.interfaces.filter((a) => (a.fields?.length ?? 0) > 0).length} 个接口已补</div>
          </div>
          <div className="rounded-xl border bg-card p-4">
            <div className="text-[11px] text-muted-foreground">业务链路 / 运维手册 / 自测题</div>
            <div className="mt-1 text-[22px] font-bold tabular-nums">
              {scope.flows.length}<span className="mx-1 text-[13px] font-normal text-muted-foreground">/</span>{scope.runbooks.length}<span className="mx-1 text-[13px] font-normal text-muted-foreground">/</span>{scope.selfChecks.length}
            </div>
            <div className="mt-1 text-[11px] text-muted-foreground">术语表 {project.glossary?.length ?? 0} 条 · 架构决策 {project.adrs?.length ?? 0} 条</div>
          </div>
        </div>

        {categories.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {categories.map((cat) => {
              const list = findings.filter((f) => f.category === cat);
              const w = list.filter((f) => f.level === 'warn').length;
              return (
                <span
                  key={cat}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px]',
                    w > 0 ? 'border-warning/40 bg-warning/5 text-warning' : 'bg-card text-muted-foreground',
                  )}
                >
                  {cat}
                  <span className="font-semibold tabular-nums">{list.length}</span>
                </span>
              );
            })}
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
          <button
            onClick={() => reload()}
            className="inline-flex items-center gap-1 rounded-md border bg-card px-2.5 py-1 text-primary transition-colors hover:border-primary/40 hover:bg-primary/5"
          >
            <RefreshCw className="h-3 w-3" /> 重新巡检
          </button>
          <span>也可以在助手里直接问「巡检一下档案缺口」，由智能体汇总并带你逐项跳转处理。</span>
        </div>
      </WikiSection>

      {/* 待处理缺口 */}
      <WikiSection
        id="findings"
        title="待处理缺口"
        hint={findings.length > 0 ? `共 ${findings.length} 项，按分类列出，点「去处理」直达对应档案` : '当前项目档案没有发现明显缺口'}
      >
        {findings.length === 0 ? (
          <WikiEmpty title="档案体检全部通过" hint="接口、变更、字段字典、业务链路、运维手册、术语与自测题都没有发现明显缺口。" />
        ) : (
          <div className="space-y-6">
            {categories.map((cat) => {
              const list = findings.filter((f) => f.category === cat);
              return (
                <div key={cat}>
                  <div className="mb-2 flex items-center gap-2">
                    <h3 className="text-[13px] font-semibold">{cat}</h3>
                    <span className="text-[11px] text-muted-foreground">{list.length} 项</span>
                  </div>
                  <div className="space-y-2">
                    {list.map((f) => {
                      const canFix = !!f.fix && plan.some((p) => p.kind === f.fix);
                      return (
                        <div key={f.id} className="rounded-xl border bg-card p-3.5">
                          <div className="flex items-start gap-2.5">
                            {f.level === 'warn' ? (
                              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                            ) : (
                              <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[13px] font-medium leading-6">{f.title}</span>
                                {canFix && (
                                  <Badge variant="outline" className="gap-1 border-primary/30 px-1.5 py-0 text-[10px] text-primary">
                                    <Wand2 className="h-2.5 w-2.5" /> 可一键补齐
                                  </Badge>
                                )}
                              </div>
                              <p className="mt-1 text-[12px] leading-6 text-muted-foreground">{f.detail}</p>
                            </div>
                            {f.route && (
                              <button
                                onClick={() => {
                                  const route = f.route!;
                                  // 变更详情：就地弹框打开，底部页面保持巡检页不动
                                  const cm = /\/changes\?open=([^&]+)/.exec(route);
                                  if (cm) {
                                    const changeNo = decodeURIComponent(cm[1]);
                                    openChangeDialog(code ?? '', changeNo, route.includes('edit=1'));
                                    return;
                                  }
                                  const detail = parseInterfaceLink(route);
                                  if (detail) {
                                    // 字段字典缺口：直达接口详情的字段字典页签
                                    openInterfaceDialog(detail.code, detail.interfaceId, undefined, undefined, false, route.includes('tab=fields') ? 'fields' : undefined);
                                    return;
                                  }
                                  navigate(route);
                                }}
                                className="inline-flex shrink-0 items-center gap-1 rounded-md border bg-card px-2.5 py-1 text-[11px] font-medium text-primary transition-colors hover:border-primary/40 hover:bg-primary/5"
                              >
                                去处理 <ArrowRight className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </WikiSection>

      {/* 一键补齐 */}
      <WikiSection
        id="fix"
        title="一键补齐"
        hint="根据现有档案生成草稿，写入前可逐项预览"
      >
        {!admin ? (
          <div className="flex items-start gap-2.5 rounded-xl border border-dashed bg-muted/20 p-4 text-[12px] leading-6 text-muted-foreground">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>
              一键补齐会写入项目档案，仅管理员可执行。当前账号为普通用户，可查看上方缺口并点「去处理」手工完善，或联系管理员在「系统维护 → 权限管理」确认权限后执行。
            </span>
          </div>
        ) : fixablePlan.length === 0 ? (
          <WikiEmpty title="当前没有可自动补齐的缺口" />
        ) : (
          <div className="space-y-4" key={tick}>
            <div className="flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2.5 text-[11px] leading-5 text-muted-foreground">
              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <span>
                生成的草稿都会带「自动生成，请人工确认」标记，补齐后立即生效。
                不会覆盖已有的同类数据（只在对应缺口为空时写入）。
              </span>
            </div>

            <div className="space-y-2">
              {fixablePlan.map((item) => {
                const checked = selected.has(item.kind);
                return (
                  <div key={item.kind} className={cn('rounded-xl border p-3.5 transition-colors', checked ? 'border-primary/40 bg-primary/[0.03]' : 'bg-card')}>
                    <label className="flex cursor-pointer items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggle(item.kind)}
                        className="mt-1 h-3.5 w-3.5 accent-[hsl(var(--primary))]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-semibold">{item.label}</span>
                          <span className="text-[11px] text-muted-foreground">{item.desc}</span>
                        </div>
                        <ul className="mt-2 space-y-1 rounded-lg border bg-muted/20 px-3 py-2 text-[11px] leading-5 text-muted-foreground">
                          {item.lines.slice(0, 6).map((line, i) => (
                            <li key={i} className="break-words">{line}</li>
                          ))}
                          {item.lines.length > 6 && <li>…其余 {item.lines.length - 6} 行</li>}
                        </ul>
                      </div>
                    </label>
                  </div>
                );
              })}
            </div>

            {confirming ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/40 bg-warning/5 px-4 py-3">
                <span className="text-[12px] leading-6">
                  将把选中的 {selectedKinds.length} 项草稿写入「{project.projectName}」的项目档案并同步服务端数据库，确认执行？
                </span>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" className="h-8" disabled={applying} onClick={() => setConfirming(false)}>
                    取消
                  </Button>
                  <Button size="sm" className="h-8 gap-1.5" disabled={applying} onClick={() => void runFix()}>
                    {applying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />} 确认补齐并写入数据库
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-muted-foreground">
                  已选 {selectedKinds.length}/{fixablePlan.length} 项
                  {selectedKinds.length < fixablePlan.length && (
                    <button
                      onClick={() => { setSelected(new Set(fixablePlan.map((p) => p.kind))); setConfirming(false); }}
                      className="ml-2 text-primary hover:underline"
                    >
                      全选
                    </button>
                  )}
                </span>
                <Button
                  size="sm"
                  className="h-8 gap-1.5"
                  disabled={selectedKinds.length === 0}
                  onClick={() => setConfirming(true)}
                >
                  <Wand2 className="h-3.5 w-3.5" /> 一键补齐所选（{selectedKinds.length}）
                </Button>
              </div>
            )}
          </div>
        )}
      </WikiSection>
    </WikiPage>
  );
}
