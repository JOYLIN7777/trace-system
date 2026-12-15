import { useEffect, useState } from 'react';
import { CheckCircle2, Database, ExternalLink, Loader2, XCircle } from 'lucide-react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  PROVIDERS, applyProviderPreset, isAgentConfigured, saveAgentConfig, testAgentConnection,
  type AgentConfig, type AgentProvider,
} from '@/lib/agent';
import {
  RAG_PROVIDERS, loadRagUserConfig, saveRagUserConfig, resolveEmbeddingConfigFrom,
  ragStats, ragTest, syncProjectRag, syncAllRag,
  type RagUserConfig, type RagStats,
} from '@/lib/rag';
import { cn } from '@/lib/utils';

/**
 * 智能体设置表单（可独立嵌入系统维护弹框，也可被 AgentSettingsDialog 包裹为弹窗）：
 * 服务商 / Base URL / 模型 / API Key / 自动跳转 + 向量检索（RAG）配置与索引同步。
 */
export function AgentSettingsForm({
  config,
  projectCode,
  onSaved,
  onCancel,
  saveLabel = '保存并启用',
}: {
  config: AgentConfig;
  /** 当前所在项目编码（用于同步当前项目的向量索引） */
  projectCode?: string | null;
  onSaved?: (cfg: AgentConfig) => void;
  onCancel?: () => void;
  saveLabel?: string;
}) {
  const [draft, setDraft] = useState<AgentConfig>(config);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  // 向量检索（RAG）配置与状态
  const [rag, setRag] = useState<RagUserConfig>(() => loadRagUserConfig());
  const [stats, setStats] = useState<RagStats | null>(null);
  const [ragBusy, setRagBusy] = useState<'' | 'test' | 'one' | 'all'>('');
  const [ragProgress, setRagProgress] = useState('');
  const [ragMsg, setRagMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setDraft(config);
    setTestResult(null);
    setRag(loadRagUserConfig());
    setRagMsg(null);
    setRagProgress('');
    setRagBusy('');
    ragStats(projectCode ?? undefined)
      .then((s) => setStats(s))
      .catch(() => setStats(null));
    // 只在挂载/切换项目时初始化；父组件重渲染不覆盖正在编辑的草稿
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectCode]);

  const preset = PROVIDERS[draft.provider];
  const ragPreset = RAG_PROVIDERS[rag.provider] ?? RAG_PROVIDERS.dashscope;
  const effectiveEmbedding = resolveEmbeddingConfigFrom(draft, rag);

  function pickProvider(p: AgentProvider) {
    setDraft((d) => ({ ...applyProviderPreset(p, d.apiKey), autoNavigate: d.autoNavigate }));
    setTestResult(null);
  }

  function save() {
    saveAgentConfig(draft);
    saveRagUserConfig(rag);
    onSaved?.(draft);
  }

  async function runTest() {
    setTesting(true);
    setTestResult(null);
    const r = await testAgentConnection(draft);
    setTestResult(r);
    setTesting(false);
  }

  async function runRagTest() {
    setRagBusy('test');
    setRagMsg(null);
    try {
      const r = await ragTest(effectiveEmbedding ?? undefined);
      setRagMsg({ ok: true, text: `向量模型连接成功：${r.model}（${r.dimensions} 维，耗时 ${r.latencyMs}ms）` });
    } catch (e) {
      setRagMsg({ ok: false, text: (e as Error).message });
    } finally {
      setRagBusy('');
    }
  }

  async function runSyncCurrent() {
    if (!projectCode) return;
    setRagBusy('one');
    setRagMsg(null);
    setRagProgress(`正在向量化「${projectCode}」…`);
    try {
      // 先把当前草稿写入本地，保证 syncProjectRag 读到最新 Embedding 配置
      saveAgentConfig(draft);
      saveRagUserConfig(rag);
      const r = await syncProjectRag(projectCode, (p) => {
        setRagProgress(`正在向量化「${projectCode}」：分块 ${p.done}/${p.total}（复用 ${p.reused}，新向量化 ${p.embedded}）`);
      });
      setRagMsg({ ok: true, text: `已同步「${projectCode}」向量索引：${r.chunks} 个分块（复用 ${r.reused ?? 0}，新向量化 ${r.embedded ?? 0}，${r.model} · ${r.dimensions} 维）` });
      const s = await ragStats(projectCode).catch(() => null);
      if (s) setStats(s);
    } catch (e) {
      setRagMsg({ ok: false, text: (e as Error).message });
    } finally {
      setRagBusy('');
      setRagProgress('');
    }
  }

  async function runSyncAll() {
    setRagBusy('all');
    setRagMsg(null);
    try {
      saveAgentConfig(draft);
      saveRagUserConfig(rag);
      const r = await syncAllRag((done, total, code, detail) => {
        setRagProgress(
          code
            ? `正在向量化 ${code}（${done + 1}/${total}）${detail ? ` · ${detail}` : ''}…`
            : '正在汇总…',
        );
      });
      const failText = r.failed.length > 0 ? `；失败 ${r.failed.length} 个项目：${r.failed.map((f) => `${f.projectCode}（${f.error}）`).join('；')}` : '';
      setRagMsg({ ok: r.failed.length === 0, text: `已同步 ${r.projects} 个项目，共 ${r.chunks} 个分块${failText}` });
      const s = await ragStats(projectCode ?? undefined).catch(() => null);
      if (s) setStats(s);
    } catch (e) {
      setRagMsg({ ok: false, text: (e as Error).message });
    } finally {
      setRagBusy('');
      setRagProgress('');
    }
  }

  const currentChunks = projectCode ? stats?.projects.find((p) => p.projectCode === projectCode)?.chunks ?? 0 : 0;

  return (
    <div className="space-y-4">
      {/* 服务商 */}
      <div>
        <div className="mb-1.5 text-xs font-medium text-muted-foreground">模型服务商</div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {(Object.keys(PROVIDERS) as AgentProvider[]).map((key) => (
            <button
              key={key}
              onClick={() => pickProvider(key)}
              className={cn(
                'rounded-lg border px-2.5 py-2 text-left text-xs transition-colors',
                draft.provider === key
                  ? 'border-primary bg-primary/5 font-medium text-primary'
                  : 'bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground',
              )}
            >
              {PROVIDERS[key].label}
            </button>
          ))}
        </div>
        {preset.hint && <p className="mt-1.5 text-[11px] text-muted-foreground">{preset.hint}</p>}
      </div>

      {/* Base URL */}
      <div>
        <div className="mb-1.5 text-xs font-medium text-muted-foreground">Base URL（OpenAI 兼容地址）</div>
        <Input
          value={draft.baseUrl}
          onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
          placeholder="https://api.deepseek.com/v1"
          className="h-9 font-mono text-xs"
        />
      </div>

      {/* 模型 */}
      <div>
        <div className="mb-1.5 text-xs font-medium text-muted-foreground">模型名称</div>
        <Input
          value={draft.model}
          onChange={(e) => setDraft({ ...draft, model: e.target.value })}
          placeholder="deepseek-chat"
          className="h-9 font-mono text-xs"
        />
      </div>

      {/* API Key */}
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">API Key</span>
          {preset.keyUrl && (
            <a
              href={preset.keyUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
            >
              去申请 Key <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
        <Input
          type="password"
          value={draft.apiKey}
          onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
          placeholder="sk-..."
          className="h-9 font-mono text-xs"
        />
        <p className="mt-1.5 text-[11px] leading-5 text-muted-foreground">
          由管理员在此统一配置，保存在服务端同步存储（你自己的后端），所有登录用户共用；请勿将后端暴露到公网。开发环境请求经 Vite 代理转发（/llm/{draft.provider}）以规避浏览器跨域；生产部署经 Nginx 同源代理。
        </p>
      </div>

      {/* 向量检索（RAG） */}
      <div className="space-y-3 rounded-lg border bg-muted/20 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
            <Database className="h-3.5 w-3.5 text-primary" /> 向量检索（RAG）
          </span>
          <Badge variant={effectiveEmbedding ? 'default' : 'outline'} className="px-1.5 py-0 text-[10px]">
            {effectiveEmbedding ? '已启用' : '未启用'}
          </Badge>
        </div>
        <p className="text-[11px] leading-5 text-muted-foreground">
          把项目档案写入 pgvector 向量库，问答和智能体检索会做语义召回（与关键词混合排序）。下方留空则复用上方模型服务商的 Key（DashScope / OpenAI / 混元支持 /embeddings；DeepSeek 不支持，需要单独填写）。
        </p>
        <div>
          <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">向量服务商（独立配置，可留空）</div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {(Object.keys(RAG_PROVIDERS) as RagUserConfig['provider'][]).map((key) => (
              <button
                key={key}
                onClick={() => setRag((r) => ({ ...r, provider: key, baseUrl: '', model: '' }))}
                className={cn(
                  'rounded-md border px-2 py-1.5 text-left text-[11px] transition-colors',
                  rag.provider === key
                    ? 'border-primary bg-primary/5 font-medium text-primary'
                    : 'bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground',
                )}
              >
                {RAG_PROVIDERS[key].label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <Input
            value={rag.baseUrl}
            onChange={(e) => setRag({ ...rag, baseUrl: e.target.value })}
            placeholder={ragPreset.baseUrl || 'https://.../v1'}
            className="h-8 font-mono text-[11px]"
            title="Embedding Base URL（OpenAI 兼容）"
          />
          <Input
            value={rag.model}
            onChange={(e) => setRag({ ...rag, model: e.target.value })}
            placeholder={ragPreset.model || 'text-embedding-v3'}
            className="h-8 font-mono text-[11px]"
            title="Embedding 模型名称"
          />
        </div>
        <Input
          type="password"
          value={rag.apiKey}
          onChange={(e) => setRag({ ...rag, apiKey: e.target.value })}
          placeholder="Embedding API Key（留空则复用上方模型 Key）"
          className="h-8 font-mono text-[11px]"
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-[11px]"
            onClick={runRagTest}
            disabled={ragBusy !== '' || !effectiveEmbedding}
          >
            {ragBusy === 'test' && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
            测试向量模型
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-[11px]"
            onClick={runSyncCurrent}
            disabled={ragBusy !== '' || !effectiveEmbedding || !projectCode}
            title={projectCode ? `重建「${projectCode}」的向量索引` : '请先进入某个项目'}
          >
            {ragBusy === 'one' && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
            同步当前项目
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-[11px]"
            onClick={runSyncAll}
            disabled={ragBusy !== '' || !effectiveEmbedding}
          >
            {ragBusy === 'all' && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
            同步全部项目
          </Button>
        </div>
        {ragProgress && (
          <p className="text-[11px] leading-5 text-primary">{ragProgress}（增量同步：只对新增/改动的内容调用 Embedding，未变化的分块直接复用已有向量）</p>
        )}
        {stats && (
          <p className="text-[11px] leading-5 text-muted-foreground">
            向量库共 {stats.total} 个分块
            {projectCode ? `，当前项目 ${currentChunks} 个` : ''}
            {stats.projects.length > 0 ? `（${stats.projects.map((p) => `${p.projectCode} ${p.chunks}`).join('、')}）` : ''}
            {' · '}服务端默认模型：{stats.embeddingConfigured ? stats.model : '未配置'}
          </p>
        )}
        {ragMsg && (
          <div
            className={cn(
              'flex items-start gap-2 rounded-md border p-2.5 text-[11px] leading-5',
              ragMsg.ok ? 'border-success/30 bg-success/5 text-success' : 'border-destructive/30 bg-destructive/5 text-destructive',
            )}
          >
            {ragMsg.ok ? <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0" /> : <XCircle className="mt-0.5 h-3 w-3 shrink-0" />}
            <span className="break-words">{ragMsg.text}</span>
          </div>
        )}
      </div>

      {/* 自动跳转开关 */}
      <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border bg-muted/30 p-3">
        <input
          type="checkbox"
          checked={draft.autoNavigate}
          onChange={(e) => setDraft({ ...draft, autoNavigate: e.target.checked })}
          className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]"
        />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium">允许智能体自动跳转页面</span>
          <span className="mt-0.5 block text-[11px] leading-5 text-muted-foreground">
            开启后，你问"某个东西在哪看"或让它打开某条接口/变更，智能体会调用 open_page 工具直接切到对应页面；关闭则只在回答里给链接。
          </span>
        </span>
      </label>

      {/* 测试结果 */}
      {testResult && (
        <div
          className={cn(
            'flex items-start gap-2 rounded-lg border p-3 text-xs leading-5',
            testResult.ok ? 'border-success/30 bg-success/5 text-success' : 'border-destructive/30 bg-destructive/5 text-destructive',
          )}
        >
          {testResult.ok ? <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
          <span>{testResult.message}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t pt-4">
        <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={runTest} disabled={testing || !draft.apiKey.trim()}>
          {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          测试连接
        </Button>
        <span className="text-[11px] text-muted-foreground">
          {isAgentConfigured(draft) ? '配置完整，保存后立即生效' : '请填写 Base URL、模型名称和 API Key'}
        </span>
        <div className="ml-auto flex gap-2">
          {onCancel && (
            <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={onCancel}>取消</Button>
          )}
          <Button size="sm" className="h-8 text-xs" onClick={save} disabled={!isAgentConfigured(draft)}>{saveLabel}</Button>
        </div>
      </div>
    </div>
  );
}

/** 智能体设置弹窗（助手头部齿轮入口，仅管理员可用；普通用户在「账号菜单 → 智能体设置」不可见） */
export function AgentSettingsDialog({
  open,
  onOpenChange,
  config,
  onChange,
  projectCode,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  config: AgentConfig;
  onChange: (c: AgentConfig) => void;
  /** 当前所在项目编码（用于同步当前项目的向量索引） */
  projectCode?: string | null;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] w-[94vw] max-w-lg overflow-y-auto overscroll-contain p-0">
        <DialogHeader className="border-b p-5 pb-4">
          <DialogTitle className="text-base">智能体设置</DialogTitle>
          <DialogDescription className="text-xs leading-5">
            接入真实大模型（OpenAI 兼容协议，支持工具调用）。配置由管理员统一维护，保存在服务端同步存储（你自己的后端），所有登录用户共用；请勿将后端暴露到公网。
          </DialogDescription>
        </DialogHeader>
        <div className="p-5">
          {open && (
            <AgentSettingsForm
              config={config}
              projectCode={projectCode}
              onSaved={(c) => {
                onChange(c);
                onOpenChange(false);
              }}
              onCancel={() => onOpenChange(false)}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
