/**
 * 服务端用量统计面板（仅管理员）：
 * 按时间范围查看智能体 token 消耗——总量、按模型、按项目、按天与最近调用记录。
 * 数据来自后端 GET /api/v1/agent/usage/stats?days=，来自 agent_usage_log 表。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  BarChart3, RefreshCw, Loader2, CheckCircle2, XCircle, Clock, AlertTriangle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fetchAgentUsageStats, type AgentUsageStats } from '@/lib/agentApi';
import { getAllProjects } from '@/lib/project';
import { cn } from '@/lib/utils';

const RANGE_OPTIONS: Array<{ days: number; label: string }> = [
  { days: 7, label: '近 7 天' },
  { days: 30, label: '近 30 天' },
  { days: 90, label: '近 90 天' },
  { days: 0, label: '全部' },
];

function fmtNum(n: number | undefined | null): string {
  const v = Number(n ?? 0) || 0;
  if (v >= 100_000_000) return `${(v / 100_000_000).toFixed(2)} 亿`;
  if (v >= 10_000) return `${(v / 10_000).toFixed(2)} 万`;
  return v.toLocaleString('zh-CN');
}

function fmtMs(ms: number | undefined | null): string {
  const v = Number(ms ?? 0) || 0;
  if (v <= 0) return '—';
  if (v >= 1000) return `${(v / 1000).toFixed(2)}s`;
  return `${Math.round(v)}ms`;
}

function fmtPct(part: number, total: number): string {
  if (!total) return '—';
  return `${((part / total) * 100).toFixed(1)}%`;
}

export function AgentUsagePanel() {
  const [days, setDays] = useState(30);
  const [stats, setStats] = useState<AgentUsageStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (d: number) => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchAgentUsageStats(d);
      setStats(data);
    } catch (e) {
      const msg = (e as Error).message || '加载用量统计失败';
      setError(msg);
      setStats(null);
      toast.error(`加载用量统计失败：${msg}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(days);
  }, [days, load]);

  /** 项目编码 → 项目名称（展示更友好） */
  const projectNames = useMemo(() => {
    const map = new Map<string, string>();
    try {
      getAllProjects().forEach((p) => map.set(p.projectCode, p.projectName));
    } catch {
      // ignore
    }
    return map;
  }, []);

  const projectLabel = (code: string | undefined | null) => {
    const c = (code ?? '').trim();
    if (!c) return '项目列表页 / 未归属';
    return projectNames.get(c) ? `${projectNames.get(c)}（${c}）` : c;
  };

  const total = stats?.total;
  const dailyMax = useMemo(() => {
    const list = stats?.daily ?? [];
    return Math.max(1, ...list.map((d) => Number(d.totalTokens ?? 0)));
  }, [stats]);

  return (
    <div className="space-y-4">
      {/* 顶部说明 + 时间范围 + 刷新 */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/20 bg-primary/5 px-3 py-2.5">
        <BarChart3 className="h-4 w-4 shrink-0 text-primary" />
        <span className="min-w-0 flex-1 text-[11px] leading-5 text-muted-foreground">
          按项目、按模型查看智能体 token 消耗。数据来自服务端调用日志（每次对话代理请求记一条，含成功/失败与耗时）；统计范围：{stats ? (stats.days > 0 ? `最近 ${stats.days} 天` : '全部') : '—'}。
        </span>
        <div className="flex shrink-0 items-center gap-1 rounded-lg bg-card p-1">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.days}
              onClick={() => setDays(opt.days)}
              disabled={loading && days === opt.days}
              className={cn(
                'rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors',
                days === opt.days ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <Button
          variant="outline"
          size="sm"
          className="h-8 shrink-0 gap-1.5"
          disabled={loading}
          onClick={() => void load(days)}
          title="刷新用量统计"
        >
          <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} /> 刷新
        </Button>
      </div>

      {loading && !stats && (
        <div className="flex items-center justify-center gap-2 rounded-xl border px-4 py-10 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> 正在加载用量统计…
        </div>
      )}

      {error && !loading && (
        <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs leading-relaxed text-destructive">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {stats && total && (
        <>
          {/* 总量卡片 */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border p-4">
              <div className="text-[11px] text-muted-foreground">请求数 / 成功率</div>
              <div className="mt-1.5 text-[20px] font-semibold leading-none">{fmtNum(total.requests)}</div>
              <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1 text-emerald-600">
                  <CheckCircle2 className="h-3 w-3" /> 成功 {fmtNum(total.successCount)}
                </span>
                <span className="inline-flex items-center gap-1 text-destructive">
                  <XCircle className="h-3 w-3" /> 失败 {fmtNum(total.failedCount)}
                </span>
                <span className="ml-auto">成功率 {fmtPct(total.successCount, total.requests)}</span>
              </div>
            </div>
            <div className="rounded-xl border p-4">
              <div className="text-[11px] text-muted-foreground">总 Tokens</div>
              <div className="mt-1.5 text-[20px] font-semibold leading-none">{fmtNum(total.totalTokens)}</div>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 text-[11px] text-muted-foreground">
                <span>输入 {fmtNum(total.promptTokens)}</span>
                <span>输出 {fmtNum(total.completionTokens)}</span>
              </div>
            </div>
            <div className="rounded-xl border p-4">
              <div className="text-[11px] text-muted-foreground">平均耗时</div>
              <div className="mt-1.5 inline-flex items-center gap-1.5 text-[20px] font-semibold leading-none">
                <Clock className="h-4 w-4 text-primary" /> {fmtMs(total.avgDurationMs)}
              </div>
              <div className="mt-2 text-[11px] text-muted-foreground">按全部请求（含失败）平均</div>
            </div>
            <div className="rounded-xl border p-4">
              <div className="text-[11px] text-muted-foreground">平均每次 Tokens</div>
              <div className="mt-1.5 text-[20px] font-semibold leading-none">
                {fmtNum(total.requests > 0 ? Math.round(total.totalTokens / total.requests) : 0)}
              </div>
              <div className="mt-2 text-[11px] text-muted-foreground">覆盖 {stats.byModel.length} 个模型 / {stats.byProject.length} 个项目</div>
            </div>
          </div>

          {/* 按模型 */}
          <div className="overflow-hidden rounded-xl border">
            <div className="flex items-center justify-between border-b bg-muted/30 px-4 py-2.5">
              <span className="text-[12px] font-medium text-muted-foreground">按模型统计（{stats.byModel.length}）</span>
            </div>
            {stats.byModel.length === 0 ? (
              <div className="px-4 py-6 text-center text-[11px] text-muted-foreground">当前时间范围内没有模型调用记录</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left">
                  <thead className="border-b bg-muted/20 text-[11px] text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2 font-medium">模型</th>
                      <th className="px-3 py-2 font-medium">服务商</th>
                      <th className="px-3 py-2 text-right font-medium">请求数</th>
                      <th className="px-3 py-2 text-right font-medium">失败</th>
                      <th className="px-3 py-2 text-right font-medium">输入 Tokens</th>
                      <th className="px-3 py-2 text-right font-medium">输出 Tokens</th>
                      <th className="px-3 py-2 text-right font-medium">总 Tokens</th>
                      <th className="px-4 py-2 text-right font-medium">平均耗时</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y text-[12px]">
                    {stats.byModel.map((row, i) => (
                      <tr key={`${row.modelId ?? 'x'}-${row.model}-${i}`} className="hover:bg-muted/20">
                        <td className="px-4 py-2.5 font-mono text-[11.5px] font-medium">{row.model || '—'}</td>
                        <td className="px-3 py-2.5 text-[11.5px] text-muted-foreground">{row.provider || '—'}</td>
                        <td className="px-3 py-2.5 text-right">{fmtNum(row.requests)}</td>
                        <td className={cn('px-3 py-2.5 text-right', row.failedCount > 0 && 'text-destructive')}>{fmtNum(row.failedCount)}</td>
                        <td className="px-3 py-2.5 text-right">{fmtNum(row.promptTokens)}</td>
                        <td className="px-3 py-2.5 text-right">{fmtNum(row.completionTokens)}</td>
                        <td className="px-3 py-2.5 text-right font-medium">{fmtNum(row.totalTokens)}</td>
                        <td className="px-4 py-2.5 text-right text-muted-foreground">{fmtMs(row.avgDurationMs)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* 按项目 */}
          <div className="overflow-hidden rounded-xl border">
            <div className="flex items-center justify-between border-b bg-muted/30 px-4 py-2.5">
              <span className="text-[12px] font-medium text-muted-foreground">按项目统计（{stats.byProject.length}）</span>
            </div>
            {stats.byProject.length === 0 ? (
              <div className="px-4 py-6 text-center text-[11px] text-muted-foreground">当前时间范围内没有项目调用记录</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-left">
                  <thead className="border-b bg-muted/20 text-[11px] text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2 font-medium">项目</th>
                      <th className="px-3 py-2 text-right font-medium">请求数</th>
                      <th className="px-3 py-2 text-right font-medium">失败</th>
                      <th className="px-3 py-2 text-right font-medium">输入 Tokens</th>
                      <th className="px-3 py-2 text-right font-medium">输出 Tokens</th>
                      <th className="px-4 py-2 text-right font-medium">总 Tokens</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y text-[12px]">
                    {stats.byProject.map((row) => (
                      <tr key={row.projectCode || '__none__'} className="hover:bg-muted/20">
                        <td className="px-4 py-2.5">
                          {row.projectCode ? (
                            <span>{projectLabel(row.projectCode)}</span>
                          ) : (
                            <span className="text-muted-foreground">项目列表页 / 未归属</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right">{fmtNum(row.requests)}</td>
                        <td className={cn('px-3 py-2.5 text-right', row.failedCount > 0 && 'text-destructive')}>{fmtNum(row.failedCount)}</td>
                        <td className="px-3 py-2.5 text-right">{fmtNum(row.promptTokens)}</td>
                        <td className="px-3 py-2.5 text-right">{fmtNum(row.completionTokens)}</td>
                        <td className="px-4 py-2.5 text-right font-medium">{fmtNum(row.totalTokens)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* 按天 */}
          <div className="overflow-hidden rounded-xl border">
            <div className="flex items-center justify-between border-b bg-muted/30 px-4 py-2.5">
              <span className="text-[12px] font-medium text-muted-foreground">按天趋势（{stats.daily.length} 天有调用）</span>
            </div>
            {stats.daily.length === 0 ? (
              <div className="px-4 py-6 text-center text-[11px] text-muted-foreground">当前时间范围内没有调用记录</div>
            ) : (
              <div className="max-h-64 space-y-1.5 overflow-y-auto px-4 py-3">
                {stats.daily.map((d) => (
                  <div key={d.day} className="flex items-center gap-2 text-[11px]">
                    <span className="w-[84px] shrink-0 font-mono text-muted-foreground">{d.day}</span>
                    <div className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary/70"
                        style={{ width: `${Math.max(2, Math.round((Number(d.totalTokens ?? 0) / dailyMax) * 100))}%` }}
                      />
                    </div>
                    <span className="w-[92px] shrink-0 text-right font-medium">{fmtNum(d.totalTokens)}</span>
                    <span className="w-[64px] shrink-0 text-right text-muted-foreground">{fmtNum(d.requests)} 次</span>
                    <span className={cn('w-[48px] shrink-0 text-right', d.failedCount > 0 ? 'text-destructive' : 'text-muted-foreground')}>
                      {d.failedCount > 0 ? `失败 ${d.failedCount}` : '—'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 最近调用记录 */}
          <div className="overflow-hidden rounded-xl border">
            <div className="flex items-center justify-between border-b bg-muted/30 px-4 py-2.5">
              <span className="text-[12px] font-medium text-muted-foreground">最近调用记录（{stats.recent.length}）</span>
            </div>
            {stats.recent.length === 0 ? (
              <div className="px-4 py-6 text-center text-[11px] text-muted-foreground">暂无调用记录</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left">
                  <thead className="border-b bg-muted/20 text-[11px] text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2 font-medium">时间</th>
                      <th className="px-3 py-2 font-medium">用户</th>
                      <th className="px-3 py-2 font-medium">项目</th>
                      <th className="px-3 py-2 font-medium">模型</th>
                      <th className="px-3 py-2 text-right font-medium">Tokens</th>
                      <th className="px-3 py-2 text-right font-medium">耗时</th>
                      <th className="px-4 py-2 font-medium">结果</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y text-[11.5px]">
                    {stats.recent.map((r) => (
                      <tr key={r.id} className="align-top hover:bg-muted/20">
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-muted-foreground">{r.createTime || '—'}</td>
                        <td className="whitespace-nowrap px-3 py-2.5">{r.userName || '—'}</td>
                        <td className="px-3 py-2.5">{r.projectCode ? projectLabel(r.projectCode) : <span className="text-muted-foreground">项目列表页 / 未归属</span>}</td>
                        <td className="px-3 py-2.5 font-mono text-[11px]">{r.model || '—'}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right" title={`输入 ${r.promptTokens} · 输出 ${r.completionTokens}`}>
                          {fmtNum(r.totalTokens)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right text-muted-foreground">{fmtMs(r.durationMs)}</td>
                        <td className="px-4 py-2.5">
                          {r.success === false ? (
                            <span className="inline-flex items-start gap-1 text-destructive">
                              <XCircle className="mt-0.5 h-3 w-3 shrink-0" />
                              <span className="break-words">{r.errorMessage || '调用失败'}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-emerald-600">
                              <CheckCircle2 className="h-3 w-3" /> 成功
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-dashed bg-muted/20 px-4 py-3 text-[11px] leading-5 text-muted-foreground">
            说明：用量在每次对话请求结束时由服务端记录（含失败请求与错误原因）；项目维度按请求携带的当前项目编码归属，项目列表页提问归入「项目列表页 / 未归属」。
          </div>
        </>
      )}
    </div>
  );
}
