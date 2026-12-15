import { useEffect, useRef, useState } from 'react';
import {
  Plus, Upload, FileJson, CheckCircle2, AlertCircle, Github, FolderOpen, Loader2, Star, GitBranch,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  createProject, importProject, validateProjectCode, saveUserArchive,
  type CreateProjectInput,
} from '@/lib/projectStore';
import {
  importFromGitHub, scanLocalFolder, type ImportPreview,
} from '@/lib/projectImport';
import type { ArchiveStatus } from '@/types';
import { cn } from '@/lib/utils';

const TEXTAREA_CLS =
  'w-full rounded-md border border-input bg-card px-3 py-2 text-sm shadow-soft transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1';

const SAMPLE_JSON = `{
  "projectCode": "demo-order",
  "projectName": "订单中心",
  "description": "订单创建、支付回调与履约状态流转服务",
  "owner": "张三",
  "status": "使用中",
  "techStack": ["Spring Boot", "MySQL", "Redis"],
  "modules": [
    { "name": "order-api", "desc": "订单对外接口", "owner": "张三" }
  ],
  "glossary": [
    { "term": "履约单", "meaning": "订单支付成功后生成的执行单据" }
  ],
  "setupSteps": ["安装 JDK 17 与 Maven", "执行 db/schema.sql 初始化库表"],
  "dependencies": ["MySQL 8.0", "Redis 7"],
  "accessEntry": "http://localhost:8081",
  "adrs": [
    { "code": "ADR-001", "title": "订单号使用雪花算法", "decision": "全局唯一且趋势递增", "reason": "避免分库分表后主键冲突" }
  ]
}`;

type Mode = 'github' | 'local' | 'create' | 'import';

const MODES: Array<{ key: Mode; label: string; icon: typeof Github }> = [
  { key: 'github', label: 'GitHub 地址导入', icon: Github },
  { key: 'local', label: '本地文件夹导入', icon: FolderOpen },
  { key: 'create', label: '手动填写', icon: Plus },
  { key: 'import', label: '导入 JSON', icon: FileJson },
];

interface FormState {
  projectCode: string;
  projectName: string;
  owner: string;
  status: ArchiveStatus;
  description: string;
  techStack: string;
  modules: string;
  glossary: string;
  setupSteps: string;
  dependencies: string;
  accessEntry: string;
}

const EMPTY_FORM: FormState = {
  projectCode: '',
  projectName: '',
  owner: '',
  status: '使用中',
  description: '',
  techStack: '',
  modules: '',
  glossary: '',
  setupSteps: '',
  dependencies: '',
  accessEntry: '',
};

function splitPairs(text: string): Array<[string, string]> {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(/[|｜]/).map((s) => s.trim());
      return [parts[0] ?? '', parts.slice(1).join(' ').trim()] as [string, string];
    });
}

function splitList(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function splitTags(text: string): string[] {
  return text
    .split(/[,，、;；]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 导入预览卡片：GitHub / 本地文件夹共用 */
function ImportPreviewCard({ preview }: { preview: ImportPreview }) {
  return (
    <div className="rounded-xl border bg-muted/20 p-4">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[15px] font-semibold">{preview.projectName}</span>
            <span className="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-primary">
              {preview.projectCode}
            </span>
            <Badge variant="outline" className="text-[10px] font-normal">
              {preview.sourceType === 'github' ? 'GitHub 导入' : '本地文件夹导入'}
            </Badge>
          </div>
          <p className="mt-1.5 line-clamp-2 text-xs leading-5 text-muted-foreground">
            {preview.description || '暂无描述'}
          </p>
          {preview.sourceType === 'github' && preview.repoInfo && (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
              <span className="font-mono">{preview.repoInfo.fullName}</span>
              {preview.repoInfo.language && <span>{preview.repoInfo.language}</span>}
              <span className="inline-flex items-center gap-1"><Star className="h-3 w-3" /> {preview.repoInfo.stars}</span>
              <span className="inline-flex items-center gap-1"><GitBranch className="h-3 w-3" /> {preview.repoInfo.defaultBranch}</span>
            </div>
          )}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 border-t pt-3 text-center">
        <div>
          <div className="text-[17px] font-bold leading-none tabular-nums">{preview.interfaces.length}</div>
          <div className="mt-1 text-[11px] text-muted-foreground">解析出的接口</div>
        </div>
        <div>
          <div className="text-[17px] font-bold leading-none tabular-nums">{preview.changes.length}</div>
          <div className="mt-1 text-[11px] text-muted-foreground">最近提交记录</div>
        </div>
        <div>
          <div className="text-[17px] font-bold leading-none tabular-nums">{preview.modules.length}</div>
          <div className="mt-1 text-[11px] text-muted-foreground">识别出的模块</div>
        </div>
      </div>

      {preview.techStack.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {preview.techStack.map((t) => (
            <Badge key={t} variant="secondary" className="text-[11px] font-normal">{t}</Badge>
          ))}
        </div>
      )}

      {preview.modules.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {preview.modules.slice(0, 8).map((m) => (
            <span key={m.name} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              {m.name}
            </span>
          ))}
          {preview.modules.length > 8 && (
            <span className="text-[10px] text-muted-foreground">+{preview.modules.length - 8}</span>
          )}
        </div>
      )}

      <p className="mt-3 text-[11px] leading-5 text-muted-foreground">
        导入后会保存到本机浏览器：项目信息、解析出的接口档案与提交记录；接口/变更页可直接查看，其余档案可后续补充。
      </p>
    </div>
  );
}

/** 新增项目：GitHub 地址导入 / 本地文件夹导入 / 手动填写 / 导入 JSON 档案包 */
export function CreateProjectDialog({
  open,
  onOpenChange,
  initialMode = 'github',
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  initialMode?: Mode;
  onCreated: (projectCode: string) => void;
}) {
  const [mode, setMode] = useState<Mode>(initialMode);

  // 手动填写
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  // JSON 导入
  const [jsonText, setJsonText] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // GitHub / 本地导入
  const [ghInput, setGhInput] = useState('');
  const [ghToken, setGhToken] = useState('');
  const [ghLoading, setGhLoading] = useState(false);
  const [ghError, setGhError] = useState<string | null>(null);
  const [localLoading, setLocalLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const folderRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setForm(EMPTY_FORM);
      setCodeError(null);
      setNameError(null);
      setJsonText('');
      setJsonError(null);
      setGhInput('');
      setGhToken('');
      setGhError(null);
      setLocalError(null);
      setPreview(null);
    }
  }, [open, initialMode]);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function onCodeChange(v: string) {
    set('projectCode', v);
    if (!v.trim()) {
      setCodeError(null);
      return;
    }
    setCodeError(validateProjectCode(v));
  }

  /** 统一落库：创建项目 + 写入导入的接口/变更档案 */
  function persistImport(p: ImportPreview) {
    const err = validateProjectCode(p.projectCode);
    if (err) {
      toast.error(err);
      return;
    }
    const created = createProject({
      projectCode: p.projectCode,
      projectName: p.projectName,
      owner: p.owner,
      status: '使用中',
      description: p.description,
      techStack: p.techStack,
      modules: p.modules,
      setupSteps: p.setupSteps,
      glossary: [],
      dependencies: [],
      sourceType: p.sourceType,
      sourceUrl: p.sourceUrl,
    });
    if (p.interfaces.length > 0 || p.changes.length > 0) {
      saveUserArchive(created.projectCode, { interfaces: p.interfaces, changes: p.changes });
    }
    toast.success(`已导入项目：${created.projectName}`, {
      description: `解析出 ${p.interfaces.length} 个接口、${p.changes.length} 条提交记录`,
    });
    onOpenChange(false);
    onCreated(created.projectCode);
  }

  function submitCreate() {
    const codeErr = validateProjectCode(form.projectCode);
    const nameErr = form.projectName.trim() ? null : '项目名称不能为空';
    setCodeError(codeErr);
    setNameError(nameErr);
    if (codeErr || nameErr) return;

    const input: CreateProjectInput = {
      projectCode: form.projectCode.trim(),
      projectName: form.projectName.trim(),
      owner: form.owner.trim(),
      status: form.status,
      description: form.description.trim(),
      techStack: splitTags(form.techStack),
      modules: splitPairs(form.modules).map(([name, desc]) => ({ name, desc, owner: '' })),
      glossary: splitPairs(form.glossary).map(([term, meaning]) => ({ term, meaning })),
      setupSteps: splitList(form.setupSteps),
      dependencies: splitList(form.dependencies),
      accessEntry: form.accessEntry.trim(),
    };
    const p = createProject(input);
    toast.success(`已创建项目：${p.projectName}`, { description: '已生成通用 8 步导读，后续可在各页面补充档案' });
    onOpenChange(false);
    onCreated(p.projectCode);
  }

  function submitImport() {
    setJsonError(null);
    const text = jsonText.trim();
    if (!text) {
      setJsonError('请粘贴 JSON 内容，或选择一个 .json 文件');
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      setJsonError(`JSON 解析失败：${(e as Error).message}`);
      return;
    }
    try {
      const p = importProject(parsed);
      toast.success(`已导入项目：${p.projectName}`);
      onOpenChange(false);
      onCreated(p.projectCode);
    } catch (e) {
      setJsonError((e as Error).message || '导入失败');
    }
  }

  function pickJsonFile(file: File | undefined) {
    if (!file) return;
    if (!/\.json$/i.test(file.name)) {
      setJsonError('只支持 .json 文件');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setJsonText(String(reader.result ?? ''));
      setJsonError(null);
    };
    reader.onerror = () => setJsonError('读取文件失败');
    reader.readAsText(file, 'utf-8');
  }

  async function analyzeGithub() {
    setGhError(null);
    setPreview(null);
    if (!ghInput.trim()) {
      setGhError('请输入 GitHub 仓库地址，如 https://github.com/owner/repo');
      return;
    }
    setGhLoading(true);
    try {
      const r = await importFromGitHub(ghInput, ghToken);
      setPreview(r);
    } catch (e) {
      setGhError((e as Error).message || '解析失败');
    } finally {
      setGhLoading(false);
    }
  }

  async function pickLocalFolder(files: FileList | null | undefined) {
    setLocalError(null);
    setPreview(null);
    if (!files || files.length === 0) return;
    setLocalLoading(true);
    try {
      const r = await scanLocalFolder(files);
      setPreview(r);
    } catch (e) {
      setLocalError((e as Error).message || '扫描失败');
    } finally {
      setLocalLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto p-0">
        <DialogHeader className="border-b p-5 pb-4">
          <DialogTitle className="text-base">新增项目</DialogTitle>
          <DialogDescription className="text-xs leading-5">
            推荐直接导入已有代码：填 GitHub 地址或选本地项目文件夹，自动识别技术栈、模块与接口；也可以手动填写或导入 JSON 档案包。
          </DialogDescription>
          <div className="mt-3 grid grid-cols-2 gap-1 rounded-md bg-muted p-1 sm:grid-cols-4">
            {MODES.map((m) => {
              const Icon = m.icon;
              return (
                <button
                  key={m.key}
                  onClick={() => {
                    setMode(m.key);
                    setPreview(null);
                    setGhError(null);
                    setLocalError(null);
                  }}
                  className={cn(
                    'flex items-center justify-center gap-1.5 rounded-sm px-2 py-1.5 text-xs font-medium transition-colors',
                    mode === m.key ? 'bg-card text-foreground shadow-soft' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icon className="h-3.5 w-3.5" /> {m.label}
                </button>
              );
            })}
          </div>
        </DialogHeader>

        {mode === 'github' && (
          <div className="space-y-4 p-5">
            <div>
              <label className="mb-1.5 block text-xs font-medium">GitHub 仓库地址</label>
              <div className="flex gap-2">
                <Input
                  value={ghInput}
                  onChange={(e) => setGhInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      analyzeGithub();
                    }
                  }}
                  placeholder="https://github.com/owner/repo 或 owner/repo"
                  className="font-mono text-xs"
                />
                <Button onClick={analyzeGithub} disabled={ghLoading} className="shrink-0">
                  {ghLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Github className="h-4 w-4" />}
                  {ghLoading ? '解析中…' : '解析仓库'}
                </Button>
              </div>
              <p className="mt-1.5 text-[11px] leading-5 text-muted-foreground">
                公开仓库无需登录即可解析；会自动读取仓库信息、文件树、README、Spring Controller 接口与最近 100 条提交记录。
              </p>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium">
                GitHub Token <span className="font-normal text-muted-foreground">（选填，私有仓库或触发限流时使用）</span>
              </label>
              <Input
                type="password"
                value={ghToken}
                onChange={(e) => setGhToken(e.target.value)}
                placeholder="ghp_… / github_pat_…"
                className="h-9 font-mono text-xs"
              />
              <p className="mt-1.5 text-[11px] leading-5 text-muted-foreground">
                Token 只用于本次解析请求，不会保存到本机或上传到本项目服务器。
              </p>
            </div>

            {ghError && (
              <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs leading-relaxed text-destructive">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="whitespace-pre-wrap">{ghError}</span>
              </div>
            )}

            {preview && <ImportPreviewCard preview={preview} />}

            <div className="flex items-center justify-end gap-2 border-t pt-4">
              <Button variant="outline" onClick={() => onOpenChange(false)}>取消</Button>
              <Button disabled={!preview} onClick={() => preview && persistImport(preview)}>
                <CheckCircle2 className="h-4 w-4" /> 导入并打开
              </Button>
            </div>
          </div>
        )}

        {mode === 'local' && (
          <div className="space-y-4 p-5">
            <div className="rounded-xl border border-dashed bg-muted/20 p-5 text-center">
              <FolderOpen className="mx-auto h-8 w-8 text-primary" />
              <div className="mt-2 text-sm font-medium">选择本地项目文件夹</div>
              <p className="mx-auto mt-1 max-w-md text-[11px] leading-5 text-muted-foreground">
                在浏览器本地扫描（不会上传代码）：自动识别技术栈、顶层模块、README 启动步骤，并解析 Spring Controller 接口。
                已自动忽略 node_modules / .git / target / dist 等目录。
              </p>
              <Button variant="outline" className="mt-3" disabled={localLoading} onClick={() => folderRef.current?.click()}>
                {localLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderOpen className="h-4 w-4" />}
                {localLoading ? '扫描中…' : '选择项目文件夹'}
              </Button>
              <input
                ref={folderRef}
                type="file"
                multiple
                className="hidden"
                {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
                onChange={(e) => {
                  pickLocalFolder(e.target.files);
                  e.target.value = '';
                }}
              />
            </div>

            {localError && (
              <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs leading-relaxed text-destructive">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="whitespace-pre-wrap">{localError}</span>
              </div>
            )}

            {preview && <ImportPreviewCard preview={preview} />}

            <div className="flex items-center justify-end gap-2 border-t pt-4">
              <Button variant="outline" onClick={() => onOpenChange(false)}>取消</Button>
              <Button disabled={!preview} onClick={() => preview && persistImport(preview)}>
                <CheckCircle2 className="h-4 w-4" /> 导入并打开
              </Button>
            </div>
          </div>
        )}

        {mode === 'create' && (
          <div className="space-y-4 p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium">
                  项目编码 <span className="text-destructive">*</span>
                </label>
                <Input
                  value={form.projectCode}
                  onChange={(e) => onCodeChange(e.target.value)}
                  placeholder="如 water-kb-rag"
                  className={cn(codeError && 'border-destructive focus-visible:ring-destructive')}
                />
                {codeError ? (
                  <p className="mt-1 flex items-start gap-1 text-[11px] text-destructive">
                    <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" /> {codeError}
                  </p>
                ) : (
                  <p className="mt-1 text-[11px] text-muted-foreground">小写字母、数字、短横线，2-40 位；用于页面地址</p>
                )}
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium">
                  项目名称 <span className="text-destructive">*</span>
                </label>
                <Input
                  value={form.projectName}
                  onChange={(e) => {
                    set('projectName', e.target.value);
                    if (nameError && e.target.value.trim()) setNameError(null);
                  }}
                  placeholder="如 水利知识库智能问答系统"
                  className={cn(nameError && 'border-destructive focus-visible:ring-destructive')}
                />
                {nameError && (
                  <p className="mt-1 flex items-start gap-1 text-[11px] text-destructive">
                    <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" /> {nameError}
                  </p>
                )}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium">负责人</label>
                <Input value={form.owner} onChange={(e) => set('owner', e.target.value)} placeholder="如 廖工" />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium">项目状态</label>
                <select
                  value={form.status}
                  onChange={(e) => set('status', e.target.value as ArchiveStatus)}
                  className="flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
                >
                  <option value="使用中">使用中</option>
                  <option value="待下线">待下线</option>
                  <option value="废弃">废弃</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium">项目一句话描述</label>
              <textarea
                value={form.description}
                onChange={(e) => set('description', e.target.value)}
                rows={2}
                placeholder="这个项目解决什么问题、服务谁"
                className={TEXTAREA_CLS}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium">技术栈</label>
              <Input
                value={form.techStack}
                onChange={(e) => set('techStack', e.target.value)}
                placeholder="用逗号分隔，如 Spring Boot, MySQL, Redis, React"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium">
                  模块 <span className="font-normal text-muted-foreground">（每行一个：模块名 | 说明）</span>
                </label>
                <textarea
                  value={form.modules}
                  onChange={(e) => set('modules', e.target.value)}
                  rows={3}
                  placeholder={'order-api | 订单对外接口\norder-job | 超时关单定时任务'}
                  className={TEXTAREA_CLS}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium">
                  术语 <span className="font-normal text-muted-foreground">（每行一个：术语 | 含义）</span>
                </label>
                <textarea
                  value={form.glossary}
                  onChange={(e) => set('glossary', e.target.value)}
                  rows={3}
                  placeholder={'履约单 | 支付成功后生成的执行单据'}
                  className={TEXTAREA_CLS}
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium">
                  本地启动步骤 <span className="font-normal text-muted-foreground">（每行一步）</span>
                </label>
                <textarea
                  value={form.setupSteps}
                  onChange={(e) => set('setupSteps', e.target.value)}
                  rows={3}
                  placeholder={'安装 JDK 17\n执行 schema.sql 初始化库表\n启动 Application'}
                  className={TEXTAREA_CLS}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium">
                  依赖与账号 <span className="font-normal text-muted-foreground">（每行一项）</span>
                </label>
                <textarea
                  value={form.dependencies}
                  onChange={(e) => set('dependencies', e.target.value)}
                  rows={3}
                  placeholder={'MySQL 8.0\nRedis 7\n测试账号 test / test123'}
                  className={TEXTAREA_CLS}
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium">访问入口</label>
              <Input
                value={form.accessEntry}
                onChange={(e) => set('accessEntry', e.target.value)}
                placeholder="如 http://localhost:8081"
              />
            </div>

            <div className="flex items-center justify-end gap-2 border-t pt-4">
              <Button variant="outline" onClick={() => onOpenChange(false)}>取消</Button>
              <Button onClick={submitCreate}>
                <CheckCircle2 className="h-4 w-4" /> 创建项目
              </Button>
            </div>
          </div>
        )}

        {mode === 'import' && (
          <div className="space-y-4 p-5">
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                <Upload className="h-3.5 w-3.5" /> 选择 .json 文件
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setJsonText(SAMPLE_JSON);
                  setJsonError(null);
                }}
              >
                填入示例模板
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  pickJsonFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <span className="text-[11px] text-muted-foreground">
                必填 projectCode、projectName，其余字段可省略
              </span>
            </div>

            <textarea
              value={jsonText}
              onChange={(e) => {
                setJsonText(e.target.value);
                if (jsonError) setJsonError(null);
              }}
              rows={14}
              spellCheck={false}
              placeholder="把项目档案 JSON 粘贴到这里…"
              className={cn(TEXTAREA_CLS, 'font-mono text-xs leading-relaxed')}
            />

            {jsonError && (
              <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs leading-relaxed text-destructive">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span className="whitespace-pre-wrap">{jsonError}</span>
              </div>
            )}

            <div className="rounded-md border bg-muted/30 p-3 text-[11px] leading-relaxed text-muted-foreground">
              支持的字段：projectCode、projectName、description、owner、status、techStack、modules（name/desc/owner）、
              glossary（term/meaning）、setupSteps、dependencies、accessEntry、adrs（code/title/decision/reason）、chains。
            </div>

            <div className="flex items-center justify-end gap-2 border-t pt-4">
              <Button variant="outline" onClick={() => onOpenChange(false)}>取消</Button>
              <Button onClick={submitImport}>
                <CheckCircle2 className="h-4 w-4" /> 导入并打开
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
