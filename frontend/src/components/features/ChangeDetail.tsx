import { lazy, Suspense, useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  GitCommitHorizontal, User, CalendarDays, GitBranch, Tag,
  AlertTriangle, FileCode2, Link2, ShieldAlert, FolderGit2, ArrowLeft, Copy, Plus, Pencil, Loader2,
} from 'lucide-react';
import { UnifiedDiffView } from '@/components/features/UnifiedDiffView';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { formatDateTime } from '@/lib/utils';
import { canEdit } from '@/lib/archiveEdit';
import { openInterfaceDialog } from '@/lib/interfaceDialog';
import { saveUserArchive, getUserArchive } from '@/lib/projectStore';
import { flushNow } from '@/lib/sync';
// CodeMirror体积较大，按需加载：只在打开"代码对比"Tab时才下载
const CodeDiff = lazy(() => import('@/components/features/CodeDiff').then((m) => ({ default: m.CodeDiff })));
import type { ChangeRecord, ChangeStatus, ChangeType } from '@/types';

const typeVariant: Record<ChangeType, 'default' | 'success' | 'warning' | 'destructive' | 'secondary'> = {
  新增: 'success', 修改: 'default', 删除: 'destructive', 修复: 'warning', 重构: 'secondary', 配置: 'outline' as never,
};
const statusVariant: Record<ChangeStatus, 'success' | 'warning' | 'default' | 'secondary'> = {
  已发布: 'success', 待评审: 'warning', 草稿: 'secondary', 废弃: 'default',
};

/** 变更详情页签取值（与 URL ?tab= 对应；默认 trace 不写入 URL） */
const CHANGE_TABS = ['trace', 'diff', 'impact'];

  /**
   * 代码对比：取自water-kb-rag真实提交ffbd3b7（TipTap编辑器内核改造）的diff片段。
 * 真实场景应从commit hash派生diff，此处按变更记录展示对应片段。
 */
const diffByCommit: Record<string, { before: string; after: string; file: string }> = {
  ffbd3b7: {
    file: 'frontend-react/src/pages/IndexPage.tsx',
    before: `// 自写contenteditable + 零宽锚点方案
function buildImageChip(att: AttachImage): HTMLElement {
  const chip = document.createElement('span')
  chip.setAttribute('contenteditable', 'false')
  // 零宽空格锚点紧贴chip，光标放其后
  return chip
}

function insertImageChip(att: AttachImage) {
  // 手动DOM插入，光标跳转/退格需手写拦截
}

<div contentEditable suppressContentEditableWarning
  data-placeholder="输入你的问题"
  onKeyDown={e => {
    // Backspace/Delete 删除chip：浏览器默认删不掉
  }} />`,
    after: `// TipTap(ProseMirror)成熟编辑器内核
import { useEditor, EditorContent } from '@tiptap/react'
import Placeholder from '@tiptap/extension-placeholder'
import { ImageChip } from '@/components/ImageChipNode'

const editor = useEditor({
  extensions: [
    Placeholder.configure({
      placeholder: '输入你的问题，Enter 发送，Shift+Enter 换行'
    }),
    ImageChip.configure({ /* inline atom node */ })
  ],
  handlePaste: (_view, event) => { /* 原生粘贴 */ }
})

// 图片chip走文档树，光标跳转/退格整体删/
// Ctrl+Z撤销/全选删除全部原生正确`,
  },
  '9cb8b8f': {
    file: 'frontend-react/src/lib/clipboard.ts',
    before: `// 复制逻辑散落在IndexPage，无统一封装
// 图片复制报错、空输入仍可发送等问题各自处理`,
    after: `// 抽公共clipboard模块（123行）+ chatFormat/markdown工具
import { clipboard } from '@/lib/clipboard'
import { formatChat } from '@/lib/chatFormat'

// 配套单测：chatFormat.test.ts / markdown.test.ts
// 设计令牌独立，补aria-label无障碍支持`,
  },
};

const fallbackDiff = {
  file: '变更涉及文件',
  before: '（该变更的代码对比请在仓库中按commit hash查看完整diff）',
  after: '（追溯锚点见"追溯信息"Tab：commit hash + 分支 + MR号）',
};

/** 信息行组件 */
function InfoRow({ icon: Icon, label, children }: { icon: typeof User; label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 py-2">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="mt-0.5 text-sm">{children}</div>
      </div>
    </div>
  );
}

export function ChangeDetail({
  record,
  open,
  onOpenChange,
  projectCode,
  onDiffSaved,
  assistantSafe = false,
  forceEdit = false,
  isolated = false,
  backLabel: backLabelProp,
}: {
  record: ChangeRecord | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectCode?: string;
  /** 粘贴/保存 diff 后通知父页面刷新档案 */
  onDiffSaved?: () => void;
  /** 从智能助手打开：弹框左移并让出右侧助手面板 */
  assistantSafe?: boolean;
  /** 外部强制展开编辑态（档案巡检「去处理」直达编辑） */
  forceEdit?: boolean;
  /** 全局弹框内使用：不读取页面 location.state 的返回状态，关闭只关闭当前弹框 */
  isolated?: boolean;
  /** 上一层返回按钮文案 */
  backLabel?: string;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [localDiff, setLocalDiff] = useState(record?.diff ?? '');
  const [pasteOpen, setPasteOpen] = useState(false);
  const [diffDraft, setDiffDraft] = useState('');
  const [diffSaving, setDiffSaving] = useState(false);
  // 追溯信息编辑（评审人 / 注意事项 / 受影响接口），供档案巡检「去处理」直达后直接补填
  const [editOpen, setEditOpen] = useState(false);
  const [editReviewer, setEditReviewer] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editApis, setEditApis] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [localTab, setLocalTab] = useState('trace');
  useEffect(() => {
    setLocalDiff(record?.diff ?? '');
    setPasteOpen(false);
    setDiffDraft('');
    setEditReviewer(record?.reviewer ?? '');
    setEditNotes(record?.notes ?? '');
    setEditApis((record?.affectedApis ?? []).join('、'));
    // 巡检深链带 edit=1 时自动展开编辑态（仅管理员）
    setEditOpen(canEdit() && (forceEdit || searchParams.get('edit') === '1'));
  }, [record?.changeNo, record?.diff, record?.reviewer, record?.notes]);
  const backOnClose = !isolated && (location.state as { backOnClose?: boolean } | null)?.backOnClose === true;
  const handleOpenChange = (v: boolean) => {
    if (!v && backOnClose) {
      navigate(-1);
      return;
    }
    onOpenChange(v);
  };
  if (!record) return null;
  const curatedDiff = diffByCommit[record.commitHash];
  const diff = curatedDiff ?? fallbackDiff;
  const unifiedDiff = (localDiff || record.diff)?.trim() ?? '';
  const isSvnChange = /svn/i.test(record.source) || /^r\d+$/.test(record.commitHash);
  const svnCommand = `svn diff -c ${record.commitHash} . > ${record.commitHash}.patch`;

  /** 把粘贴的 unified diff 写进该项目档案（服务端数据库自动同步），之后即可逐行查看 */
  async function savePastedDiff() {
    if (!canEdit()) {
      toast.error('仅管理员可编辑档案');
      return;
    }
    const text = diffDraft.trim();
    if (!text) {
      toast.error('请先粘贴 diff 内容');
      return;
    }
    if (!/^(diff |Index:|--- |\+\+\+ |@@)/m.test(text)) {
      toast.error('看起来不像 unified diff', { description: '应包含 --- / +++ 或 @@ 行，可用 svn diff -c r534 生成' });
      return;
    }
    if (!projectCode) {
      toast.error('当前没有项目编码，无法保存 diff');
      return;
    }
    setDiffSaving(true);
    try {
      const changes = getUserArchive(projectCode).changes.map((c) =>
        c.changeNo === record!.changeNo ? { ...c, diff: text.slice(0, 120000) } : c,
      );
      saveUserArchive(projectCode, { changes });
      const saved = await flushNow(['trace-user-archives']);
      setLocalDiff(text);
      setPasteOpen(false);
      setDiffDraft('');
      toast.success(saved.ok ? 'diff 已保存到服务端数据库' : 'diff 已存本机缓存，服务端数据库待同步', {
        description: saved.ok ? '现在可以在「代码对比」页签逐行查看' : saved.error,
      });
      onDiffSaved?.();
    } finally {
      setDiffSaving(false);
    }
  }

  /** 保存追溯信息（评审人 / 注意事项 / 受影响接口）到项目档案并同步服务端 */
  async function saveTraceInfo() {
    if (!projectCode || !record) return;
    if (!canEdit()) {
      toast.error('仅管理员可编辑档案');
      return;
    }
    setEditSaving(true);
    try {
      const apis = editApis.split(/[、,，\s]+/).map((s: string) => s.trim()).filter(Boolean);
      const changes = getUserArchive(projectCode).changes.map((c) =>
        c.changeNo === record!.changeNo
          ? { ...c, reviewer: editReviewer.trim(), notes: editNotes.trim(), affectedApis: apis }
          : c,
      );
      saveUserArchive(projectCode, { changes });
      const saved = await flushNow(['trace-user-archives']);
      setEditOpen(false);
      toast.success(saved.ok ? '已保存到服务端数据库' : '已存本机缓存，稍后自动同步', {
        description: saved.ok ? '评审人、注意事项与受影响接口已更新' : saved.error,
      });
      onDiffSaved?.();
    } finally {
      setEditSaving(false);
    }
  }

  const changedFiles = record.changedFiles ?? [];
  const isAutoCollected = /git|SVN/i.test(record.source);
  /** 从接口档案等页面跳转过来时带上的返回标签（location.state.backLabel）；全局弹框只认显式传入 */
  const backLabel = backLabelProp ?? (!isolated ? (location.state as { backLabel?: string } | null)?.backLabel : undefined);
  /** 当前页签写入 URL（?tab=impact 等）：跳到受影响接口后点返回，可回到原来的页签 */
  const tabParam = isolated ? localTab : (searchParams.get('tab') ?? '');
  const activeTab = CHANGE_TABS.includes(tabParam) ? tabParam : 'trace';
  const changeTab = (v: string) => {
    if (isolated) {
      setLocalTab(v);
      return;
    }
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (v === 'trace') next.delete('tab');
        else next.set('tab', v);
        return next;
      },
      { replace: true },
    );
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange} modal={!assistantSafe}>
      <DialogContent assistantSafe={assistantSafe} className="flex max-h-[88vh] w-[94vw] max-w-5xl flex-col gap-0 overflow-hidden rounded-2xl p-0">
        {/* 头部 */}
        <DialogHeader className="shrink-0 border-b p-6 pb-4">
          {backLabel && (
            <button
              onClick={() => handleOpenChange(false)}
              className="mb-3 inline-flex w-fit items-center gap-1.5 rounded-lg border bg-card px-2.5 py-1 text-xs font-medium text-primary transition-colors hover:border-primary/40 hover:bg-primary/5"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> {backLabel}
            </button>
          )}
          <div className="mb-2 flex flex-wrap items-center gap-2 pr-8">
            <span className="font-mono text-xs font-medium text-primary">{record.changeNo}</span>
            <Badge variant={typeVariant[record.changeType]}>{record.changeType}</Badge>
            <Badge variant={statusVariant[record.status]}>{record.status}</Badge>
            {record.breaking && <Badge variant="destructive">破坏性变更</Badge>}
            {isAutoCollected && <Badge variant="outline" className="text-[10px] font-normal">{isSvnChange ? 'SVN 自动采集' : 'git 自动采集'}</Badge>}
            {projectCode && canEdit() && (
              <Button
                size="sm"
                variant="outline"
                className="ml-auto h-7 gap-1 px-2.5 text-[11px]"
                onClick={() => setEditOpen((v) => !v)}
              >
                <Pencil className="h-3 w-3" /> {editOpen ? '收起编辑' : '编辑追溯信息'}
              </Button>
            )}
          </div>
          <DialogTitle className="text-lg leading-snug">{record.summary}</DialogTitle>
          <DialogDescription className="mt-1 flex items-center gap-1.5">
            <CalendarDays className="h-3.5 w-3.5" /> 登记于 {formatDateTime(record.createdAt)}
          </DialogDescription>
        </DialogHeader>

        {/* 内容 */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <Tabs value={activeTab} onValueChange={changeTab} className="p-6">
            <TabsList className="w-full justify-start">
              <TabsTrigger value="trace">追溯信息</TabsTrigger>
              <TabsTrigger value="diff">代码对比</TabsTrigger>
              <TabsTrigger value="impact">影响范围</TabsTrigger>
            </TabsList>

            {/* 追溯信息 */}
            <TabsContent value="trace" className="mt-5 space-y-5">
              {canEdit() && editOpen && (
                <section className="space-y-3 rounded-lg border border-primary/20 bg-primary/[0.03] p-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium">评审人</label>
                    <Input value={editReviewer} onChange={(e) => setEditReviewer(e.target.value)} placeholder="待指定" className="h-8 text-xs" />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium">注意事项与已知坑</label>
                    <textarea value={editNotes} onChange={(e) => setEditNotes(e.target.value)} rows={3} placeholder="记录本次改动的坑或注意点" className="w-full rounded-md border bg-background px-2.5 py-1.5 text-xs" />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium">受影响接口（顿号/逗号分隔）</label>
                    <Input value={editApis} onChange={(e) => setEditApis(e.target.value)} placeholder="接口编号，顿号或逗号分隔" className="h-8 font-mono text-xs" />
                  </div>
                  <div className="flex justify-end">
                    <Button size="sm" disabled={editSaving} onClick={() => void saveTraceInfo()} className="h-8 text-[11px]">
                      {editSaving ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null} 保存
                    </Button>
                  </div>
                </section>
              )}
              <section>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">为什么改</h4>
                <p className="rounded-md border bg-muted/40 p-3 text-sm leading-relaxed">{record.reason}</p>
                <div className="mt-2 text-xs text-muted-foreground">需求来源：{record.source}</div>
              </section>

              <section className="divide-y">
                <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">谁提的 · 谁改的</h4>
                <InfoRow icon={User} label="需求提出人">{record.requester}</InfoRow>
                <InfoRow icon={FileCode2} label="代码改动人">{record.author}</InfoRow>
                <InfoRow icon={ShieldAlert} label="评审人">{record.reviewer ?? '待指定'}</InfoRow>
              </section>

              <section className="divide-y">
                <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">追溯锚点</h4>
                <InfoRow icon={GitCommitHorizontal} label="Commit Hash">
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{record.commitHash}</code>
                </InfoRow>
                <InfoRow icon={GitBranch} label="分支">
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{record.branch}</code>
                </InfoRow>
                <InfoRow icon={Tag} label="目标版本">{record.version ?? '未指定'}</InfoRow>
                <InfoRow icon={Link2} label="代码对比">
                  <span className="text-primary">
                    {curatedDiff || unifiedDiff ? `已收录逐行 diff（由 ${record.commitHash} 派生，见「代码对比」页签）` : `未收录逐行 diff（见「代码对比」页签的文件清单）`}
                  </span>
                </InfoRow>
              </section>

              {record.notes && (
                <section>
                  <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-warning">
                    <AlertTriangle className="h-3.5 w-3.5" /> 注意事项与已知坑
                  </h4>
                  <p className="rounded-md border border-warning/30 bg-warning/5 p-3 text-sm leading-relaxed">{record.notes}</p>
                </section>
              )}
            </TabsContent>

            {/* 代码对比：CodeMirror MergeView 通用组件，支持同步滚动/行号/语法高亮/差异折叠 */}
            <TabsContent value="diff" className="mt-5">
              {curatedDiff ? (
                <>
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">
                      并排对比 · 同步滚动 · 差异高亮 · 折叠未改动区域（基于CodeMirror MergeView）
                    </p>
                    <code className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">{diff.file}</code>
                  </div>
                  <div className="mb-2 flex items-center gap-4 text-[11px] text-muted-foreground">
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-rose-200" /> 改动前</span>
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-200" /> 改动后</span>
                  </div>
                  <Suspense fallback={<div className="flex h-[460px] items-center justify-center rounded-md border bg-muted/40 text-sm text-muted-foreground">代码对比组件加载中...</div>}>
                    <CodeDiff before={diff.before} after={diff.after} fileName={diff.file} height={460} />
                  </Suspense>
                </>
              ) : unifiedDiff ? (
                <>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">
                      逐行代码对比（改动前 <span className="text-rose-600">-</span> / 改动后 <span className="text-emerald-600">+</span>）· 来自提交 {record.commitHash} 的 diff
                    </p>
                    <span className="shrink-0 text-[11px] text-muted-foreground">
                      {changedFiles.length > 0 ? `${changedFiles.length} 个文件 · ` : ''}点击文件名可折叠
                    </span>
                  </div>
                  <UnifiedDiffView diff={unifiedDiff} />
                </>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-md border border-dashed bg-muted/30 p-3 text-xs leading-6 text-muted-foreground">
                    {isSvnChange ? (
                      <>
                        SVN 工作副本的 <code className="rounded bg-muted px-1 py-0.5 font-mono">.svn/wc.db</code> 只记录“哪些文件在 {record.commitHash} 改过”和当前基线内容，
                        不保存上一版本的文件正文，所以本地导入时无法离线还原逐行 diff（这也正是这里只有文件清单的原因）。
                        在 SVN 工作副本目录下执行下面的命令，把输出粘贴进来即可像 git 一样逐行查看：
                      </>
                    ) : (
                      <>
                        该记录来自版本库自动采集，但档案里没有保存逐行 diff（本地 git 仅同步了 reflog 提交记录，或 GitHub 拉取 diff 时被限流）；可到源码仓库执行{' '}
                        <code className="rounded bg-muted px-1.5 py-0.5 font-mono">git show {record.commitHash}</code> 查看逐行差异，也可把 diff 粘贴到下面。
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <code className="min-w-0 flex-1 rounded-md border bg-card px-2.5 py-2 font-mono text-[11px]">
                      {isSvnChange ? svnCommand : `git show ${record.commitHash} > ${record.commitHash}.patch`}
                    </code>
                    <button
                      onClick={() => {
                        void navigator.clipboard.writeText(isSvnChange ? svnCommand : `git show ${record.commitHash} > ${record.commitHash}.patch`).then(
                          () => toast.success('命令已复制'),
                          () => toast.error('复制失败，请手动选择'),
                        );
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border px-2.5 py-1.5 text-[11px] text-primary transition-colors hover:bg-primary/5"
                    >
                      <Copy className="h-3 w-3" /> 复制命令
                    </button>
                    {canEdit() && (
                      <button
                        onClick={() => setPasteOpen((v) => !v)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md bg-primary px-2.5 py-1.5 text-[11px] text-primary-foreground transition-colors hover:bg-primary/90"
                      >
                        <Plus className="h-3 w-3" /> {pasteOpen ? '收起' : '粘贴 diff'}
                      </button>
                    )}
                  </div>

                  {canEdit() && pasteOpen && (
                    <div className="space-y-2 rounded-md border bg-card p-3">
                      <div className="text-[11px] text-muted-foreground">
                        粘贴 <code className="font-mono">svn diff -c {record.commitHash}</code> 或 <code className="font-mono">git show</code> 的完整输出，保存后写入服务端数据库并自动同步。
                      </div>
                      <textarea
                        value={diffDraft}
                        onChange={(e) => setDiffDraft(e.target.value)}
                        rows={8}
                        placeholder={'diff --git a/... b/...\n--- a/...\n+++ b/...\n@@ -1,3 +1,3 @@'}
                        className="w-full resize-y rounded-md border bg-muted/20 p-2 font-mono text-[11px] leading-5 outline-none focus:border-primary/50"
                      />
                      <div className="flex justify-end gap-2">
                        <button onClick={() => { setPasteOpen(false); setDiffDraft(''); }} className="rounded-md border px-2.5 py-1 text-[11px]">取消</button>
                        <button onClick={() => void savePastedDiff()} disabled={diffSaving} className="rounded-md bg-primary px-2.5 py-1 text-[11px] text-primary-foreground disabled:opacity-50">
                          {diffSaving ? '保存中…' : '保存到档案并查看'}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="text-[11px] font-medium text-muted-foreground">本次提交改动的文件清单：</div>
                  {changedFiles.length > 0 ? (
                    <ul className="divide-y overflow-hidden rounded-md border bg-card">
                      {changedFiles.map((f) => (
                        <li key={f} className="flex items-center gap-2 px-3 py-2 font-mono text-[11px] text-muted-foreground">
                          <FolderGit2 className="h-3 w-3 shrink-0 text-primary" />
                          <span className="truncate">{f}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="text-xs text-muted-foreground">该提交未记录改动文件清单。</div>
                  )}
                </div>
              )}
            </TabsContent>

            {/* 影响范围 */}
            <TabsContent value="impact" className="mt-5 space-y-4">
              <section>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">受影响接口</h4>
                {record.affectedApis.length === 0 ? (
                  <div className="text-xs text-muted-foreground">未关联到具体接口（本次提交可能只涉及前端或通用代码）</div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {record.affectedApis.map((api) => (
                      <button
                        key={api}
                        onClick={() => projectCode && openInterfaceDialog(projectCode, api, `返回变更 ${record.changeNo}`)}
                        className="rounded-md bg-primary px-2.5 py-1 font-mono text-[11px] font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                        title="查看接口档案"
                      >
                        {api}
                      </button>
                    ))}
                  </div>
                )}
              </section>
              {record.affectedPages && record.affectedPages.length > 0 && (
                <section>
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">受影响页面</h4>
                  <div className="flex flex-wrap gap-2">
                    {record.affectedPages.map((p) => <Badge key={p} variant="secondary" className="font-mono">{p}</Badge>)}
                  </div>
                </section>
              )}
              {changedFiles.length > 0 && (
                <section>
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    改动文件（{changedFiles.length}）
                  </h4>
                  <ul className="max-h-60 divide-y overflow-y-auto rounded-md border bg-card">
                    {changedFiles.map((f) => (
                      <li key={f} className="truncate px-3 py-1.5 font-mono text-[11px] text-muted-foreground">{f}</li>
                    ))}
                  </ul>
                </section>
              )}
              {record.publishedAt && (
                <section className="rounded-md border bg-muted/40 p-3 text-sm">
                  <div className="text-xs text-muted-foreground">发布时间</div>
                  <div className="mt-1">{formatDateTime(record.publishedAt)} · {record.version}</div>
                </section>
              )}
            </TabsContent>
          </Tabs>
        </div>
      </DialogContent>
    </Dialog>
  );
}
