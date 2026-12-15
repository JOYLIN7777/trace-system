import { useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, Loader2, XCircle } from 'lucide-react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  PROVIDERS, applyProviderPreset, isAgentConfigured, saveAgentConfig, testAgentConnection,
  type AgentConfig, type AgentProvider,
} from '@/lib/agent';
import { cn } from '@/lib/utils';

/** 智能体模型设置：服务商 / Base URL / 模型 / API Key / 是否允许自动跳转页面 */
export function AgentSettingsDialog({
  open,
  onOpenChange,
  config,
  onChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  config: AgentConfig;
  onChange: (c: AgentConfig) => void;
}) {
  const [draft, setDraft] = useState<AgentConfig>(config);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (open) {
      setDraft(config);
      setTestResult(null);
    }
  }, [open, config]);

  const preset = PROVIDERS[draft.provider];

  function pickProvider(p: AgentProvider) {
    setDraft((d) => ({ ...applyProviderPreset(p, d.apiKey), autoNavigate: d.autoNavigate }));
    setTestResult(null);
  }

  function save() {
    saveAgentConfig(draft);
    onChange(draft);
    onOpenChange(false);
  }

  async function runTest() {
    setTesting(true);
    setTestResult(null);
    const r = await testAgentConnection(draft);
    setTestResult(r);
    setTesting(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] max-w-lg overflow-y-auto p-0">
        <DialogHeader className="border-b p-5 pb-4">
          <DialogTitle className="text-base">智能体设置</DialogTitle>
          <DialogDescription className="text-xs">
            接入真实大模型（OpenAI 兼容协议，支持工具调用）。配置只保存在本机浏览器，不会上传到本项目的服务器。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 p-5">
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
              只存在本机 localStorage。开发环境请求经 Vite 代理转发（/llm/{draft.provider}）以规避浏览器跨域；生产部署建议由后端代理转发，避免密钥暴露在浏览器。
            </p>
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
              <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => onOpenChange(false)}>取消</Button>
              <Button size="sm" className="h-8 text-xs" onClick={save} disabled={!isAgentConfigured(draft)}>保存并启用</Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
