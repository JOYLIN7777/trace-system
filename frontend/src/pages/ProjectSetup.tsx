import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { KeyRound, Plug, Pencil, Loader2 } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { WikiPage, WikiSection, WikiEmpty } from '@/components/wiki/WikiPage';
import { getProjectScope } from '@/lib/project';
import { canEdit, editProject } from '@/lib/archiveEdit';
import { PROJECTS_CHANGED_EVENT } from '@/lib/projectStore';

/** 把多行文本拆成数组（每行一项，忽略空行） */
function splitLines(text: string): string[] {
  return text.split('\n').map((s) => s.trim()).filter(Boolean);
}

/** 本地启动：启动步骤 + 外部依赖 + 访问入口与账号（原「依赖与账号」页已合并到这里） */
export default function ProjectSetup() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const [version, setVersion] = useState(0);
  const scope = useMemo(() => getProjectScope(code), [code, version]);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ setupSteps: '', dependencies: '', accessEntry: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const refresh = () => setVersion((v) => v + 1);
    window.addEventListener(PROJECTS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(PROJECTS_CHANGED_EVENT, refresh);
  }, []);

  function openEditor() {
    if (!scope) return;
    setDraft({
      setupSteps: (scope.project.setupSteps ?? []).join('\n'),
      dependencies: (scope.project.dependencies ?? []).join('\n'),
      accessEntry: scope.project.accessEntry ?? '',
    });
    setEditing(true);
  }

  async function saveInfo() {
    if (!code) return;
    setSaving(true);
    try {
      await editProject(code, () => ({
        setupSteps: splitLines(draft.setupSteps),
        dependencies: splitLines(draft.dependencies),
        accessEntry: draft.accessEntry,
      }), '启动信息已保存');
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  if (!scope || !code) {
    return (
      <Card className="flex flex-col items-center justify-center gap-3 p-12 text-center">
        <div className="text-base font-semibold">项目不存在或已下线</div>
        <button onClick={() => navigate('/')} className="text-sm text-primary hover:underline">返回项目列表</button>
      </Card>
    );
  }

  const steps = scope.project.setupSteps ?? [];
  const deps = scope.project.dependencies ?? [];
  const accessEntry = scope.project.accessEntry;

  return (
    <WikiPage
      eyebrow="上手"
      title="本地启动"
      lead="按顺序执行启动步骤把项目在本机跑起来，再核对依赖与账号是否就绪。"
      meta={
        <>
          <span>共 {steps.length} 步</span>
          <span>{deps.length} 项外部依赖</span>
        </>
      }
      toc={[
        { id: 'steps', label: '启动步骤' },
        { id: 'deps', label: '外部依赖' },
        { id: 'access', label: '访问入口与账号' },
      ]}
    >
      {canEdit() && (
        <div className="mb-4 flex justify-end">
          <Button size="sm" className="h-8 gap-1 text-[11px]" onClick={openEditor}>
            <Pencil className="h-3 w-3" /> 编辑启动信息
          </Button>
        </div>
      )}

      <WikiSection id="steps" title="启动步骤" hint="按顺序执行，每步都是完整的一条动作">
        {steps.length === 0 ? (
          <WikiEmpty
            title="还没有填写本地启动步骤"
            hint="新建项目时可在表单里按「每行一步」填写，或导入 JSON 的 setupSteps 字段补充；导入代码项目时会自动从 README / 构建文件推断。管理员也可点上方按钮填写。"
          />
        ) : (
          <ol className="space-y-3">
            {steps.map((s, i) => (
              <li key={i} className="flex gap-4 rounded-xl border bg-card p-4 sm:p-5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[13px] font-bold text-primary">
                  {i + 1}
                </span>
                <p className="min-w-0 flex-1 break-words pt-1 text-[14px] leading-7">{s}</p>
              </li>
            ))}
          </ol>
        )}
      </WikiSection>

      <WikiSection id="deps" title="外部依赖" hint="缺任何一项都跑不起来">
        {deps.length === 0 ? (
          <WikiEmpty
            title="还没有登记外部依赖"
            hint="新建项目时可按「每行一项」填写依赖与账号，或导入 JSON 的 dependencies 字段补充。管理员也可点上方按钮填写。"
          />
        ) : (
          <div className="space-y-2.5">
            {deps.map((d) => (
              <div key={d} className="flex items-start gap-3 rounded-xl border bg-card p-4">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Plug className="h-3.5 w-3.5" />
                </span>
                <p className="min-w-0 flex-1 text-[13px] leading-6">{d}</p>
              </div>
            ))}
          </div>
        )}
      </WikiSection>

      <WikiSection id="access" title="访问入口与账号" hint="本地访问地址、演示账号与生产注意事项">
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-5">
          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600">
            <KeyRound className="h-3.5 w-3.5" />
          </span>
          <p className="min-w-0 flex-1 text-[14px] leading-7">
            {accessEntry || '还没有登记访问入口与账号信息，可在新建项目时填写，或导入 JSON 的 accessEntry 字段补充。'}
          </p>
        </div>

        <div className="mt-3 rounded-xl border border-warning/30 bg-warning/5 p-4 text-[13px] leading-6 text-muted-foreground">
          <span className="font-semibold text-foreground">注意：</span>
          API Key 与 JWT 密钥一律通过环境变量注入，不落文件、不进 Git；生产环境务必替换演示密码与内置 Demo 密钥。
        </div>
      </WikiSection>

      {/* 编辑启动信息弹框（管理员） */}
      <Dialog open={editing} onOpenChange={(v) => !v && setEditing(false)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>编辑启动信息</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div>
              <label className="mb-1 block text-xs font-medium">启动步骤（每行一步）</label>
              <textarea
                value={draft.setupSteps}
                onChange={(e) => setDraft({ ...draft, setupSteps: e.target.value })}
                rows={7}
                placeholder={'1. 安装依赖\n2. 配置环境变量\n3. 启动服务'}
                className="w-full rounded-md border bg-background px-2.5 py-2 font-mono text-xs leading-6"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">外部依赖（每行一项）</label>
              <textarea
                value={draft.dependencies}
                onChange={(e) => setDraft({ ...draft, dependencies: e.target.value })}
                rows={5}
                placeholder={'Node.js 18+\nMySQL 8.0'}
                className="w-full rounded-md border bg-background px-2.5 py-2 font-mono text-xs leading-6"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">访问入口与账号</label>
              <Input
                value={draft.accessEntry}
                onChange={(e) => setDraft({ ...draft, accessEntry: e.target.value })}
                placeholder="如：http://localhost:3000，演示账号 demo/demo"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t pt-3">
            <Button variant="outline" size="sm" onClick={() => setEditing(false)}>取消</Button>
            <Button size="sm" disabled={saving} onClick={() => void saveInfo()}>
              {saving ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null} 保存
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </WikiPage>
  );
}
