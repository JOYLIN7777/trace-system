import { useEffect, useState } from 'react';
import {
  Bot, CheckCircle2, Database, ExternalLink, Loader2, Pencil, Plus, Star, Trash2, XCircle, Zap, ShieldCheck,
} from 'lucide-react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import {
  PROVIDERS, applyProviderPreset, loadAgentConfig, saveAgentConfig,
  fetchAllAgentModels, createAgentModel, updateAgentModel, deleteAgentModel,
  setDefaultAgentModel, testAgentModel, refreshAgentModels,
  readLegacyAgentConfig, clearLegacyAgentConfig,
  type AgentConfig, type AgentProvider, type AgentModelInfo, type AgentModelReq,
} from '@/lib/agent';
import {
  RAG_PROVIDERS, loadRagUserConfig, saveRagUserConfig, resolveEmbeddingConfigFrom, canReuseAgentKey,
  describeEmbeddingSource, ragStats, ragTest, syncProjectRag, syncAllRag,
  type RagUserConfig, type RagStats,
} from '@/lib/rag';
import { TOOL_PERMISSIONS } from '@/lib/toolPermissions';
import { cn } from '@/lib/utils';

/** 管理员新增/编辑模型配置的表单草稿（编辑时 apiKey 留空表示不修改原 Key） */
interface ModelDraft {
  id?: number;
  name: string;
  provider: AgentProvider;
  baseUrl: string;
  model: string;
  apiKey: string;
  enabled: boolean;
  isDefault: boolean;
}

function newModelDraft(provider: AgentProvider = 'deepseek'): ModelDraft {
  const preset = applyProviderPreset(provider);
  return { name: '', provider, baseUrl: preset.baseUrl, model: preset.model, apiKey: '', enabled: true, isDefault: false };
}

/**
 * 智能体设置表单（可独立嵌入系统维护弹框，也可被 AgentSettingsDialog 包裹为弹窗）：
 * - 模型配置（后端托管）：管理员维护多个模型（新增/编辑/删除/设默认/测试连接），API Key 加密落库不下发前端；
 * - 前端偏好：自动跳转开关；
 * - 向量检索（RAG）独立配置与索引同步（Key 留空时后端自动回退复用对话模型 Key）。
 */
export function AgentSettingsForm({
  config,
  projectCode,
  onSaved,
  onCancel,
  saveLabel = '保存设置',
}: {
  config: AgentConfig;
  /** 当前所在项目编码（用于同步当前项目的向量索引） */
  projectCode?: string | null;
  onSaved?: (cfg: AgentConfig) => void;
  onCancel?: () => void;
  saveLabel?: string;
}) {
  // ---------- 模型配置（后端托管） ----------
  const [models, setModels] = useState<AgentModelInfo[]>([]);
  const [loadingModels, setLoadingModels] = useState(true);
  const [listMsg, setListMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [editing, setEditing] = useState<ModelDraft | null>(null);
  const [formMsg, setFormMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<number | 'form' | null>(null);
  const [confirmDelId, setConfirmDelId] = useState<number | null>(null);
  /** 旧版浏览器端模型配置（数据库为空时提供一键写入数据库） */
  const [migrating, setMigrating] = useState(false);

  // ---------- 前端偏好 ----------
  const [autoNavigate, setAutoNavigate] = useState(config.autoNavigate);

  // ---------- 向量检索（RAG）配置与状态 ----------
  const [rag, setRag] = useState<RagUserConfig>(() => loadRagUserConfig());
  const [stats, setStats] = useState<RagStats | null>(null);
  const [ragBusy, setRagBusy] = useState<'' | 'test' | 'one' | 'all'>('');
  const [ragProgress, setRagProgress] = useState('');
  const [ragMsg, setRagMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function loadModels() {
    setLoadingModels(true);
    try {
      const list = await fetchAllAgentModels();
      setModels(list);
    } catch (e) {
      setListMsg({ ok: false, text: (e as Error).message || '加载模型配置失败' });
    } finally {
      setLoadingModels(false);
    }
  }

  useEffect(() => {
    setAutoNavigate(config.autoNavigate);
    setListMsg(null);
    setEditing(null);
    setFormMsg(null);
    setConfirmDelId(null);
    setRag(loadRagUserConfig());
    setRagMsg(null);
    setRagProgress('');
    setRagBusy('');
    void loadModels();
    ragStats(projectCode ?? undefined)
      .then((s) => setStats(s))
      .catch(() => setStats(null));
    // 只在挂载/切换项目时初始化；父组件重渲染不覆盖正在编辑的草稿
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectCode]);

  const agentNow = loadAgentConfig();
  const ragPreset = RAG_PROVIDERS[rag.provider] ?? RAG_PROVIDERS.dashscope;
  const effectiveEmbedding = resolveEmbeddingConfigFrom(agentNow, rag);
  /** 是否可复用当前对话模型 Key（Key 在后端，由后端自动回退） */
  const reuseAgentKey = canReuseAgentKey(agentNow);
  const embeddingReady = Boolean(effectiveEmbedding) || reuseAgentKey;
  const embeddingSource = describeEmbeddingSource();
  /** 浏览器里残留的旧版模型配置（仅数据库里还没有模型时提示迁移） */
  const legacy = models.length === 0 ? readLegacyAgentConfig() : null;
  const legacyMasked = legacy ? `${legacy.apiKey.slice(0, 4)}****${legacy.apiKey.slice(-4)}` : '';

  /** 把旧版浏览器端配置写入服务端数据库，成功后清理浏览器里的明文 Key */
  async function migrateLegacy() {
    const cfg = readLegacyAgentConfig();
    if (!cfg) {
      setListMsg({ ok: false, text: '没有可迁移的旧配置（可能已被清理），请点「新增模型」重新填写' });
      return;
    }
    setMigrating(true);
    setListMsg(null);
    setFormMsg(null);
    try {
      await createAgentModel({
        name: `${PROVIDERS[cfg.provider]?.label ?? cfg.provider} / ${cfg.model}`,
        provider: cfg.provider,
        baseUrl: cfg.baseUrl,
        model: cfg.model,
        apiKey: cfg.apiKey,
        enabled: true,
        isDefault: true,
      });
      await refreshAgentModels();
      const list = await fetchAllAgentModels().catch(() => []);
      setModels(list);
      clearLegacyAgentConfig();
      setListMsg({ ok: true, text: `已把旧配置（${cfg.model}）写入数据库并设为默认模型，浏览器里的明文 Key 已清理` });
      onSaved?.(loadAgentConfig());
    } catch (e) {
      setFormMsg({ ok: false, text: (e as Error).message || '写入数据库失败' });
    } finally {
      setMigrating(false);
    }
  }

  // ---------- 模型配置操作 ----------

  function startAdd() {
    setFormMsg(null);
    setConfirmDelId(null);
    setEditing({ ...newModelDraft('deepseek'), isDefault: models.length === 0 });
  }

  function startEdit(m: AgentModelInfo) {
    setFormMsg(null);
    setConfirmDelId(null);
    setEditing({
      id: m.id,
      name: m.name,
      provider: m.provider,
      baseUrl: m.baseUrl,
      model: m.model,
      apiKey: '',
      enabled: m.enabled,
      isDefault: m.isDefault,
    });
  }

  function pickDraftProvider(p: AgentProvider) {
    setEditing((d) => {
      if (!d) return d;
      const preset = applyProviderPreset(p);
      return { ...d, provider: p, baseUrl: preset.baseUrl, model: preset.model };
    });
    setFormMsg(null);
  }

  async function submitModel() {
    if (!editing) return;
    const baseUrl = editing.baseUrl.trim();
    const modelName = editing.model.trim();
    if (!baseUrl || !modelName) {
      setFormMsg({ ok: false, text: '请填写 Base URL 与模型名称' });
      return;
    }
    if (!editing.id && !editing.apiKey.trim()) {
      setFormMsg({ ok: false, text: '新增模型需要填写 API Key' });
      return;
    }
    const req: AgentModelReq = {
      name: editing.name.trim() || modelName,
      provider: editing.provider,
      baseUrl,
      model: modelName,
      enabled: editing.enabled,
      isDefault: editing.isDefault,
    };
    if (editing.apiKey.trim()) req.apiKey = editing.apiKey.trim();
    setSaving(true);
    setFormMsg(null);
    try {
      if (editing.id) await updateAgentModel(editing.id, req);
      else await createAgentModel(req);
      await refreshAgentModels();
      const list = await fetchAllAgentModels().catch(() => models);
      setModels(list);
      setEditing(null);
      setListMsg({ ok: true, text: editing.id ? '模型配置已更新' : '模型配置已新增' });
      onSaved?.(loadAgentConfig());
    } catch (e) {
      setFormMsg({ ok: false, text: (e as Error).message || '保存失败' });
    } finally {
      setSaving(false);
    }
  }

  async function testDraft() {
    if (!editing) return;
    if (!editing.baseUrl.trim() || !editing.model.trim()) {
      setFormMsg({ ok: false, text: '请先填写 Base URL 与模型名称' });
      return;
    }
    if (!editing.id && !editing.apiKey.trim()) {
      setFormMsg({ ok: false, text: '请先填写 API Key' });
      return;
    }
    setTestingId('form');
    setFormMsg(null);
    try {
      const r = await testAgentModel({
        modelId: editing.id,
        provider: editing.provider,
        baseUrl: editing.baseUrl.trim(),
        model: editing.model.trim(),
        apiKey: editing.apiKey.trim() || undefined,
      });
      setFormMsg({ ok: r.ok, text: r.message || (r.ok ? '连接成功' : '连接失败') });
    } catch (e) {
      setFormMsg({ ok: false, text: (e as Error).message || '测试失败' });
    } finally {
      setTestingId(null);
    }
  }

  async function testSaved(m: AgentModelInfo) {
    setTestingId(m.id);
    setListMsg(null);
    try {
      const r = await testAgentModel({ modelId: m.id });
      setListMsg({ ok: r.ok, text: `${m.name || m.model}：${r.message || (r.ok ? '连接成功' : '连接失败')}` });
    } catch (e) {
      setListMsg({ ok: false, text: `${m.name || m.model}：${(e as Error).message || '测试失败'}` });
    } finally {
      setTestingId(null);
    }
  }

  async function makeDefault(m: AgentModelInfo) {
    setSaving(true);
    setListMsg(null);
    try {
      await setDefaultAgentModel(m.id);
      await refreshAgentModels();
      setModels((prev) => prev.map((x) => ({ ...x, isDefault: x.id === m.id })));
      setListMsg({ ok: true, text: `已将「${m.name || m.model}」设为默认模型` });
      onSaved?.(loadAgentConfig());
    } catch (e) {
      setListMsg({ ok: false, text: (e as Error).message || '设置默认模型失败' });
    } finally {
      setSaving(false);
    }
  }

  async function removeModel(m: AgentModelInfo) {
    setSaving(true);
    setListMsg(null);
    try {
      await deleteAgentModel(m.id);
      await refreshAgentModels();
      setModels((prev) => prev.filter((x) => x.id !== m.id));
      setConfirmDelId(null);
      if (editing?.id === m.id) setEditing(null);
      setListMsg({ ok: true, text: `已删除模型配置「${m.name || m.model}」` });
      onSaved?.(loadAgentConfig());
    } catch (e) {
      setListMsg({ ok: false, text: (e as Error).message || '删除失败' });
    } finally {
      setSaving(false);
    }
  }

  // ---------- 前端偏好保存 ----------

  function savePreferences() {
    const cur = loadAgentConfig();
    saveAgentConfig({ ...cur, autoNavigate });
    saveRagUserConfig(rag);
    onSaved?.({ ...cur, autoNavigate });
  }

  // ---------- RAG 操作 ----------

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
      // 先把当前偏好写入本地，保证 syncProjectRag 读到最新 Embedding 配置
      saveAgentConfig({ ...loadAgentConfig(), autoNavigate });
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
      saveAgentConfig({ ...loadAgentConfig(), autoNavigate });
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
      {/* 模型配置（后端托管，支持多模型） */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
            <Bot className="h-3.5 w-3.5 text-primary" /> 模型配置（后端托管）
          </span>
          <Button
            variant="outline"
            size="sm"
            className="h-7 gap-1 text-[11px]"
            onClick={startAdd}
            disabled={!!editing || saving}
          >
            <Plus className="h-3 w-3" /> 新增模型
          </Button>
        </div>
        <p className="text-[11px] leading-5 text-muted-foreground">
          API Key 由后端加密保存（AES-256-GCM），不再下发到浏览器；对话请求走后端代理，前端只记录“当前选中的模型”。
          已启用的模型登录用户可在助手头部切换，熔断或不可用时后端自动回退到其它健康模型。
        </p>

        {loadingModels ? (
          <div className="flex items-center gap-1.5 rounded-lg border border-dashed p-3 text-[11px] text-muted-foreground">
            <Loader2 className="h-3 w-3 animate-spin" /> 正在加载模型配置…
          </div>
        ) : models.length === 0 ? (
          <div className="space-y-2">
            <div className="rounded-lg border border-dashed p-3 text-center text-[11px] text-muted-foreground">
              还没有模型配置。点「新增模型」填写服务商、模型名称与 API Key 即可接入真实智能体。
            </div>
            {legacy && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/5 px-3 py-2 text-[11px] leading-5">
                <span className="min-w-0 flex-1">
                  检测到浏览器里还保留着旧版模型配置：
                  <span className="font-medium">{PROVIDERS[legacy.provider]?.label ?? legacy.provider} · {legacy.model}</span>
                  <span className="text-muted-foreground">（Key {legacyMasked}，{legacy.baseUrl}）</span>
                  。写入数据库后所有用户都能用，不用重新填 Key。
                </span>
                <Button
                  size="sm"
                  className="h-7 shrink-0 gap-1 text-[11px]"
                  disabled={migrating || saving}
                  onClick={() => void migrateLegacy()}
                >
                  {migrating ? <Loader2 className="h-3 w-3 animate-spin" /> : <Database className="h-3 w-3" />}
                  写入数据库
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-1.5">
            {models.map((m) => (
              <div
                key={m.id}
                className={cn(
                  'rounded-lg border bg-card p-2.5',
                  editing?.id === m.id && 'border-primary/50',
                  !m.enabled && 'opacity-70',
                )}
              >
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-[12px] font-medium">{m.name || m.model}</span>
                      {m.isDefault && <Badge className="px-1.5 py-0 text-[10px]">默认</Badge>}
                      <Badge variant={m.enabled ? 'success' : 'outline'} className="px-1.5 py-0 text-[10px]">
                        {m.enabled ? '已启用' : '已停用'}
                      </Badge>
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      {PROVIDERS[m.provider]?.label ?? m.provider} · {m.model} · {m.apiKeyMasked || (m.hasApiKey ? '已配置 Key' : '未配置 Key')}
                    </div>
                    <div className="truncate text-[10px] text-muted-foreground/80">{m.baseUrl}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      onClick={() => void testSaved(m)}
                      disabled={testingId !== null || saving}
                      title="测试连接（使用已保存的 Key）"
                      className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
                    >
                      {testingId === m.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Zap className="h-3 w-3" />}
                    </button>
                    <button
                      onClick={() => void makeDefault(m)}
                      disabled={m.isDefault || saving || testingId !== null}
                      title={m.isDefault ? '当前默认模型' : '设为默认模型'}
                      className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
                    >
                      <Star className={cn('h-3 w-3', m.isDefault && 'fill-warning text-warning')} />
                    </button>
                    <button
                      onClick={() => startEdit(m)}
                      disabled={saving}
                      title="编辑模型配置"
                      className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      onClick={() => setConfirmDelId(confirmDelId === m.id ? null : m.id)}
                      disabled={saving}
                      title="删除模型配置"
                      className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-destructive disabled:opacity-40"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                {confirmDelId === m.id && (
                  <div className="mt-2 flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-2 py-1.5 text-[11px] text-destructive">
                    <span className="min-w-0 flex-1">确认删除「{m.name || m.model}」？删除后使用该模型的会话将自动回退到其它启用模型。</span>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-6 px-2 text-[11px]"
                      onClick={() => setConfirmDelId(null)}
                      disabled={saving}
                    >
                      取消
                    </Button>
                    <Button
                      variant="destructive"
                      size="sm"
                      className="h-6 px-2 text-[11px]"
                      onClick={() => void removeModel(m)}
                      disabled={saving}
                    >
                      确认删除
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {listMsg && (
          <div
            className={cn(
              'flex items-start gap-2 rounded-md border p-2.5 text-[11px] leading-5',
              listMsg.ok ? 'border-success/30 bg-success/5 text-success' : 'border-destructive/30 bg-destructive/5 text-destructive',
            )}
          >
            {listMsg.ok ? <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0" /> : <XCircle className="mt-0.5 h-3 w-3 shrink-0" />}
            <span className="break-words">{listMsg.text}</span>
          </div>
        )}

        {/* 新增 / 编辑模型表单 */}
        {editing && (
          <div className="space-y-2.5 rounded-lg border border-primary/30 bg-muted/20 p-3">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold">{editing.id ? '编辑模型配置' : '新增模型配置'}</span>
              <button
                onClick={() => { setEditing(null); setFormMsg(null); }}
                className="text-[11px] text-muted-foreground transition-colors hover:text-foreground"
              >
                取消
              </button>
            </div>
            <div>
              <div className="mb-1 text-[11px] text-muted-foreground">配置名称（显示在助手头部，可留空默认用模型名）</div>
              <Input
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                placeholder="例如：DeepSeek 对话"
                className="h-8 text-xs"
              />
            </div>
            <div>
              <div className="mb-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                模型服务商
                {PROVIDERS[editing.provider]?.keyUrl && (
                  <a
                    href={PROVIDERS[editing.provider].keyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-0.5 text-primary hover:underline"
                  >
                    去申请 Key <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                )}
              </div>
              <Select
                value={editing.provider}
                onChange={(e) => pickDraftProvider(e.target.value as AgentProvider)}
                aria-label="模型服务商"
                className="h-8 text-xs"
              >
                {(Object.keys(PROVIDERS) as AgentProvider[]).map((key) => (
                  <option key={key} value={key}>
                    {PROVIDERS[key].label}
                  </option>
                ))}
              </Select>
              {PROVIDERS[editing.provider]?.hint && (
                <p className="mt-1 text-[10px] text-muted-foreground">{PROVIDERS[editing.provider].hint}</p>
              )}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <div className="mb-1 text-[11px] text-muted-foreground">Base URL（OpenAI 兼容地址）</div>
                <Input
                  value={editing.baseUrl}
                  onChange={(e) => setEditing({ ...editing, baseUrl: e.target.value })}
                  placeholder="https://api.deepseek.com/v1"
                  className="h-8 font-mono text-[11px]"
                />
              </div>
              <div>
                <div className="mb-1 text-[11px] text-muted-foreground">模型名称</div>
                <Input
                  value={editing.model}
                  onChange={(e) => setEditing({ ...editing, model: e.target.value })}
                  placeholder="deepseek-chat"
                  className="h-8 font-mono text-[11px]"
                />
              </div>
            </div>
            <div>
              <div className="mb-1 text-[11px] text-muted-foreground">
                API Key{editing.id ? '（留空表示不修改原 Key）' : ''}
              </div>
              <Input
                type="password"
                value={editing.apiKey}
                onChange={(e) => setEditing({ ...editing, apiKey: e.target.value })}
                placeholder={editing.id ? '留空不修改' : 'sk-...'}
                className="h-8 font-mono text-[11px]"
                autoComplete="new-password"
              />
            </div>
            <div className="flex flex-wrap items-center gap-4 text-[11px]">
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={editing.enabled}
                  onChange={(e) => setEditing({ ...editing, enabled: e.target.checked })}
                  className="h-3.5 w-3.5 accent-[hsl(var(--primary))]"
                />
                启用（登录用户可在助手中选择）
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={editing.isDefault}
                  onChange={(e) => setEditing({ ...editing, isDefault: e.target.checked })}
                  className="h-3.5 w-3.5 accent-[hsl(var(--primary))]"
                />
                设为默认模型
              </label>
            </div>
            {formMsg && (
              <div
                className={cn(
                  'flex items-start gap-2 rounded-md border p-2.5 text-[11px] leading-5',
                  formMsg.ok ? 'border-success/30 bg-success/5 text-success' : 'border-destructive/30 bg-destructive/5 text-destructive',
                )}
              >
                {formMsg.ok ? <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0" /> : <XCircle className="mt-0.5 h-3 w-3 shrink-0" />}
                <span className="break-words">{formMsg.text}</span>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-[11px]"
                onClick={() => void testDraft()}
                disabled={testingId === 'form' || saving}
              >
                {testingId === 'form' && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
                测试连接
              </Button>
              <Button
                size="sm"
                className="h-7 text-[11px]"
                onClick={() => void submitModel()}
                disabled={saving || testingId === 'form'}
              >
                {saving && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
                {editing.id ? '保存修改' : '保存模型'}
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* 向量检索（RAG） */}
      <div className="space-y-3 rounded-lg border bg-muted/20 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
            <Database className="h-3.5 w-3.5 text-primary" /> 向量检索（RAG）
          </span>
          <Badge variant={embeddingReady ? 'default' : 'outline'} className="px-1.5 py-0 text-[10px]">
            {embeddingReady ? '已启用' : '未启用'}
          </Badge>
        </div>
        <p className="text-[11px] leading-5 text-muted-foreground">
          把项目档案写入 pgvector 向量库，问答和智能体检索会做语义召回（与关键词混合排序）。
          下方独立配置留空时，由后端自动回退复用对话模型服务商的 Key（DashScope / OpenAI / 混元支持 /embeddings；DeepSeek 不支持，需要单独填写）。
          {embeddingReady && <span className="ml-1 text-foreground/70">当前来源：{embeddingSource.label}。</span>}
        </p>
        <div>
          <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">向量服务商（独立配置，可留空）</div>
          <Select
            value={rag.provider}
            onChange={(e) => {
              const key = e.target.value as RagUserConfig['provider'];
              setRag((r) => ({ ...r, provider: key, baseUrl: '', model: '' }));
            }}
            aria-label="向量服务商"
            className="h-8 text-[12px]"
          >
            {(Object.keys(RAG_PROVIDERS) as RagUserConfig['provider'][]).map((key) => (
              <option key={key} value={key}>
                {RAG_PROVIDERS[key].label}
              </option>
            ))}
          </Select>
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
          placeholder="Embedding API Key（留空则复用对话模型 Key）"
          className="h-8 font-mono text-[11px]"
          autoComplete="new-password"
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-[11px]"
            onClick={runRagTest}
            disabled={ragBusy !== '' || !embeddingReady}
          >
            {ragBusy === 'test' && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
            测试向量模型
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-7 text-[11px]"
            onClick={runSyncCurrent}
            disabled={ragBusy !== '' || !embeddingReady || !projectCode}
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
            disabled={ragBusy !== '' || !embeddingReady}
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

      {/* 工具权限注册表（按角色限制可用工具） */}
      <div className="rounded-lg border bg-muted/20 p-3">
        <div className="flex items-center gap-2 text-[13px] font-semibold">
          <ShieldCheck className="h-3.5 w-3.5 text-primary" /> 工具权限注册表
        </div>
        <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
          按登录角色限制智能体可调用的工具：普通用户仅可使用只读查询类工具；写入项目档案（save_project_analysis）仅管理员可用，且仍需用户在提问时二次确认授权。
          前端按角色过滤工具定义并在执行前校验，后端代理会按同名注册表再过滤一次兜底。
        </p>
        <div className="mt-2 overflow-hidden rounded-md border bg-card">
          <table className="w-full text-left">
            <thead className="border-b bg-muted/40 text-[10.5px] text-muted-foreground">
              <tr>
                <th className="px-2.5 py-1.5 font-medium">工具</th>
                <th className="px-2.5 py-1.5 font-medium">类型</th>
                <th className="px-2.5 py-1.5 font-medium">管理员</th>
                <th className="px-2.5 py-1.5 font-medium">普通用户</th>
              </tr>
            </thead>
            <tbody className="divide-y text-[11px]">
              {TOOL_PERMISSIONS.map((p) => (
                <tr key={p.name}>
                  <td className="px-2.5 py-1.5">
                    <span className="font-medium">{p.label}</span>
                    <span className="ml-1.5 font-mono text-[10px] text-muted-foreground">{p.name}</span>
                  </td>
                  <td className="px-2.5 py-1.5">
                    <Badge variant={p.write ? 'destructive' : 'secondary'} className="px-1.5 py-0 text-[10px]">
                      {p.write ? '写入' : '只读'}
                    </Badge>
                  </td>
                  <td className="px-2.5 py-1.5">
                    {p.roles.includes('admin')
                      ? <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                      : <XCircle className="h-3 w-3 text-muted-foreground" />}
                  </td>
                  <td className="px-2.5 py-1.5">
                    {p.roles.includes('user')
                      ? <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                      : <XCircle className="h-3 w-3 text-muted-foreground" />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 自动跳转开关（浏览器端偏好） */}
      <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border bg-muted/30 p-3">
        <input
          type="checkbox"
          checked={autoNavigate}
          onChange={(e) => setAutoNavigate(e.target.checked)}
          className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]"
        />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium">允许智能体自动跳转页面</span>
          <span className="mt-0.5 block text-[11px] leading-5 text-muted-foreground">
            开启后，你问"某个东西在哪看"或让它打开某条接口/变更，智能体会调用 open_page 工具直接切到对应页面；关闭则只在回答里给链接。
          </span>
        </span>
      </label>

      <div className="flex flex-wrap items-center gap-2 border-t pt-4">
        <span className="text-[11px] text-muted-foreground">
          模型与 API Key 保存在服务端数据库，所有登录用户共用；自动跳转与向量独立配置保存在当前浏览器。
        </span>
        <div className="ml-auto flex gap-2">
          {onCancel && (
            <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={onCancel}>关闭</Button>
          )}
          <Button size="sm" className="h-8 text-xs" onClick={savePreferences}>{saveLabel}</Button>
        </div>
      </div>
    </div>
  );
}

/** 智能体设置弹窗（独立弹窗形式，保留兼容；主入口在「系统维护 → 智能体设置」） */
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
      <DialogContent className="flex max-h-[88vh] w-[94vw] max-w-2xl flex-col gap-0 overflow-hidden rounded-2xl p-0">
        <DialogHeader className="shrink-0 border-b p-5 pb-4">
          <DialogTitle className="text-base">智能体设置</DialogTitle>
          <DialogDescription className="text-xs leading-5">
            接入真实大模型（OpenAI 兼容协议，支持工具调用）。模型与 API Key 由管理员在此维护，加密保存在服务端数据库，所有登录用户共用；请勿将后端暴露到公网。
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5">
          {open && (
            <AgentSettingsForm
              config={config}
              projectCode={projectCode}
              onSaved={(c) => onChange(c)}
              onCancel={() => onOpenChange(false)}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
