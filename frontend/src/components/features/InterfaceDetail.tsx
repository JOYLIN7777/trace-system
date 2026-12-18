import { useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import { ArrowLeft, ArrowRightLeft, ChevronDown, ChevronUp, Database, User, FileText, FileCode2, GitCommitHorizontal, ChevronRight, Clock, Pencil, Plus, Trash2, Loader2 } from 'lucide-react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { canEdit, editBucket } from '@/lib/archiveEdit';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { getProjectScope } from '@/lib/project';
import { formatDateTime } from '@/lib/utils';
import type { ArchiveStatus, ChangeType, FieldDictItem, InterfaceArchive } from '@/types';

/** 接口详情页签取值（与 URL ?tab= 对应；默认 business 不写入 URL） */
const INTERFACE_TABS = ['business', 'relation', 'fields', 'changes'];

const statusVariant: Record<ArchiveStatus, 'success' | 'secondary' | 'warning'> = {
  使用中: 'success', 废弃: 'secondary', 待下线: 'warning',
};
const changeTypeVariant: Record<ChangeType, 'default' | 'success' | 'warning' | 'destructive' | 'secondary'> = {
  新增: 'success', 修改: 'default', 删除: 'destructive', 修复: 'warning', 重构: 'secondary', 配置: 'secondary',
};

/**
 * 清理字段说明里的冗余前缀：历史导入数据可能带有「请求体（@RequestBody） SwConProjectRecordQueryDTO.id：主键ID」
 * 这种与字段列重复的前缀，展示时只保留字段自身含义。
 */
function cleanFieldDesc(desc: string | undefined): string {
  const raw = (desc ?? '').trim();
  if (!raw) return '—';
  const stripped = raw
    .replace(/^(?:请求体|查询参数|路径参数|请求头|上传分片|对象参数)（[^）]*）\s*/, '')
    .replace(/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+\s*[：:]\s*/, '')
    .trim();
  return stripped || '—';
}

/** 关联关系展示：调用了谁 / 被谁调用，左侧源 -> 右侧目标 */
function RelationPanel({ title, items, tone }: { title: string; items: string[]; tone: 'primary' | 'success' }) {
  const wrapClass = tone === 'primary' ? 'bg-primary/5' : 'bg-success/5';
  const dotClass = tone === 'primary' ? 'bg-primary' : 'bg-success';
  return (
    <div className="rounded-md border p-3">
      <div className="mb-2 text-xs font-semibold text-muted-foreground">{title}</div>
      <div className="space-y-1.5">
        {items.length === 0 ? (
          <div className="text-xs text-muted-foreground">无</div>
        ) : (
          items.map((item) => (
            <div key={item} className={`flex items-center gap-2 rounded-sm ${wrapClass} px-2 py-1.5 text-xs`}>
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`} />
              <span className="truncate">{item}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function InterfaceDetail({
  record,
  fieldDict,
  open,
  onOpenChange,
  projectCode,
  syncTabToUrl = true,
  backLabel: backLabelProp,
  onBack,
  assistantSafe = false,
  initialTab,
}: {
  record: InterfaceArchive | null;
  fieldDict: FieldDictItem[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectCode?: string;
  /** 全局弹框模式不把页签写进当前页 URL，避免污染其他页面 */
  syncTabToUrl?: boolean;
  backLabel?: string;
  onBack?: () => void;
  assistantSafe?: boolean;
  /** 全局弹框指定初始页签（如字段字典缺口直达 fields） */
  initialTab?: string;
}) {
  const [localTab, setLocalTab] = useState(initialTab && INTERFACE_TABS.includes(initialTab) ? initialTab : 'business');
  // 字段字典编辑（管理员）
  const [fieldEdit, setFieldEdit] = useState(false);
  const [fieldDraft, setFieldDraft] = useState<FieldDictItem[]>([]);
  const [fieldSaving, setFieldSaving] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [showAllChanges, setShowAllChanges] = useState(false);
  if (!record) return null;
  /** 从变更记录等页面跳转过来时带上的返回标签（location.state.backLabel） */
  const backLabel = backLabelProp ?? (location.state as { backLabel?: string } | null)?.backLabel;
  /** 从业务链路等页面跳过来时，关闭弹框直接回原页面，而不是停在目标列表页 */
  const backOnClose = (location.state as { backOnClose?: boolean } | null)?.backOnClose === true;
  const handleOpenChange = (v: boolean) => {
    if (!v && backOnClose) {
      navigate(-1);
      return;
    }
    onOpenChange(v);
  };
  /** 保存字段字典到接口档案（管理员） */
  async function saveFields() {
    if (!projectCode) return;
    setFieldSaving(true);
    try {
      const cleaned = fieldDraft.filter((f) => f.name.trim());
      await editBucket(projectCode, 'interfaces', (arr) =>
        (arr as InterfaceArchive[]).map((a) => a.interfaceId === record!.interfaceId ? { ...a, fields: cleaned } : a),
      '字段字典已保存');
      setFieldEdit(false);
    } finally {
      setFieldSaving(false);
    }
  }

  /** 当前页签写入 URL（?tab=changes）：跳到关联变更后点返回，可回到原来的「关联变更」页签 */
  const tabParam = syncTabToUrl ? (searchParams.get('tab') ?? '') : localTab;
  const activeTab = INTERFACE_TABS.includes(tabParam) ? tabParam : 'business';
  const changeTab = (v: string) => {
    if (!syncTabToUrl) {
      setLocalTab(v);
      return;
    }
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (v === 'business') next.delete('tab');
        else next.set('tab', v);
        return next;
      },
      { replace: true },
    );
  };

  const fields = fieldDict.length > 0 ? fieldDict : record.fields ?? [];
  const scope = projectCode ? getProjectScope(projectCode) : null;
  const base = projectCode ? `/projects/${projectCode}` : '';
  const linkedChanges = scope
    ? [...scope.changes]
        .filter((c) => c.affectedApis.includes(record.interfaceId))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    : [];

  return (
    <Dialog open={open} onOpenChange={handleOpenChange} modal={!assistantSafe}>
      <DialogContent assistantSafe={assistantSafe} className="flex max-h-[88vh] w-[94vw] max-w-4xl flex-col gap-0 overflow-hidden rounded-2xl p-0">
        <DialogHeader className="shrink-0 border-b p-6 pb-4">
          {backLabel && (
            <button
              onClick={() => (onBack ? onBack() : navigate(-1))}
              className="mb-3 inline-flex w-fit items-center gap-1.5 rounded-lg border bg-card px-2.5 py-1 text-xs font-medium text-primary transition-colors hover:border-primary/40 hover:bg-primary/5"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> {backLabel}
            </button>
          )}
          <div className="mb-2 flex flex-wrap items-center gap-2 pr-8">
            <span className="font-mono text-xs font-medium text-success">{record.interfaceId}</span>
            <Badge variant={statusVariant[record.status]}>{record.status}</Badge>
            <Badge variant="outline" className="font-mono">{record.method}</Badge>
            <Badge variant="secondary" className="font-normal">{record.module}</Badge>
          </div>
          <DialogTitle className="text-lg">{record.name}</DialogTitle>
          <DialogDescription className="mt-1 font-mono text-xs">{record.path}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <Tabs value={activeTab} onValueChange={changeTab} className="p-6">
            <TabsList className="w-full justify-start">
              <TabsTrigger value="business">业务说明</TabsTrigger>
              <TabsTrigger value="relation">关联关系</TabsTrigger>
              <TabsTrigger value="fields">字段字典（{fields.length}）</TabsTrigger>
              <TabsTrigger value="changes">关联变更（{linkedChanges.length}）</TabsTrigger>
            </TabsList>

            <TabsContent value="business" className="mt-5 space-y-5">
              <section>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">一句话描述</h4>
                <p className="text-sm leading-relaxed">{record.summary}</p>
              </section>
              <section>
                <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <FileText className="h-3.5 w-3.5" /> 详细业务规则
                </h4>
                <p className="whitespace-pre-wrap rounded-md border bg-muted/40 p-3 text-sm leading-relaxed">{record.detailRules}</p>
              </section>
              <section className="grid grid-cols-2 gap-3">
                <div className="rounded-md border p-3">
                  <div className="text-xs text-muted-foreground">所属模块</div>
                  <div className="mt-1 text-sm font-medium">{record.module}</div>
                </div>
                <div className="rounded-md border p-3">
                  <div className="text-xs text-muted-foreground">负责人</div>
                  <div className="mt-1 flex items-center gap-1.5 text-sm font-medium"><User className="h-3.5 w-3.5" />{record.owner}</div>
                </div>
              </section>
              {record.sourceFile && (
                <section>
                  <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <FileCode2 className="h-3.5 w-3.5" /> 源码位置
                  </h4>
                  <code className="block break-all rounded-md border bg-muted/40 px-3 py-2 font-mono text-xs text-muted-foreground">
                    {record.sourceFile}
                  </code>
                </section>
              )}
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Clock className="h-3.5 w-3.5" /> 最近更新：{formatDateTime(record.updatedAt)}
              </div>
            </TabsContent>

            <TabsContent value="relation" className="mt-5">
              <div className="h-[400px]">
                <PanelGroup direction="vertical">
                  <Panel defaultSize={55} minSize={25}>
                    <div className="h-full pb-2">
                      <div className="mb-2 flex items-center gap-1.5 text-sm font-medium">
                        <ArrowRightLeft className="h-4 w-4 text-primary" /> 调用与被调用
                      </div>
                      <div className="grid h-[calc(100%-2rem)] grid-cols-2 gap-3">
                        <RelationPanel title="调用了谁（下游依赖）" items={record.calls} tone="primary" />
                        <RelationPanel title="被谁调用（上游）" items={record.calledBy} tone="success" />
                      </div>
                    </div>
                  </Panel>
                  <PanelResizeHandle className="my-1 h-1.5 rounded-full bg-border transition-colors hover:bg-primary/50" />
                  <Panel defaultSize={45} minSize={25}>
                    <div className="h-full space-y-2">
                      <div className="flex items-center gap-1.5 text-sm font-medium">
                        <Database className="h-4 w-4 text-warning" /> 关联数据表
                      </div>
                      <div className="flex flex-wrap gap-2 rounded-md border p-3">
                        {record.relatedTables.length === 0 ? (
                          <span className="text-xs text-muted-foreground">未登记关联数据表</span>
                        ) : (
                          record.relatedTables.map((t) => (
                            <Badge key={t} variant="warning" className="font-mono">{t}</Badge>
                          ))
                        )}
                      </div>
                    </div>
                  </Panel>
                </PanelGroup>
              </div>
            </TabsContent>

            <TabsContent value="fields" className="mt-5">
              {canEdit() && projectCode && (
                <div className="mb-3 flex justify-end">
                  {fieldEdit ? (
                    <>
                      <Button size="sm" variant="outline" className="mr-2 h-8" onClick={() => setFieldEdit(false)}>取消</Button>
                      <Button size="sm" disabled={fieldSaving} className="h-8" onClick={() => void saveFields()}>
                        {fieldSaving ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null} 保存字段字典
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" variant="outline" className="h-8 gap-1.5" onClick={() => { setFieldDraft(fields.map((f) => ({ ...f }))); setFieldEdit(true); }}>
                      <Pencil className="h-3 w-3" /> 编辑字段字典
                    </Button>
                  )}
                </div>
              )}
              {fieldEdit && (
                <div className="mb-3 space-y-2 rounded-md border border-primary/20 bg-primary/[0.03] p-3">
                  {fieldDraft.map((f, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <Input value={f.name} onChange={(e) => setFieldDraft((d) => d.map((x, i) => i === idx ? { ...x, name: e.target.value } : x))} placeholder="字段名" className="h-8 font-mono text-xs" />
                      <Input value={f.type} onChange={(e) => setFieldDraft((d) => d.map((x, i) => i === idx ? { ...x, type: e.target.value } : x))} placeholder="类型" className="h-8 font-mono text-xs" />
                      <Input value={f.description ?? ''} onChange={(e) => setFieldDraft((d) => d.map((x, i) => i === idx ? { ...x, description: e.target.value } : x))} placeholder="说明" className="h-8 text-xs" />
                      <button onClick={() => setFieldDraft((d) => d.filter((_, i) => i !== idx))} className="shrink-0 rounded p-1 text-muted-foreground hover:text-destructive" title="删除"><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  ))}
                  <Button size="sm" variant="ghost" className="h-7 gap-1 text-[11px]" onClick={() => setFieldDraft((d) => [...d, { name: '', type: '', required: false, description: '' }])}>
                    <Plus className="h-3 w-3" /> 添加字段
                  </Button>
                </div>
              )}
              {fields.length === 0 && !fieldEdit ? (
                <div className="rounded-md border border-dashed p-6 text-center text-xs leading-5 text-muted-foreground">
                  该接口暂未登记字段字典。
                </div>
              ) : (
                <div className="overflow-hidden rounded-md border">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-xs text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">字段</th>
                        <th className="px-3 py-2 text-left font-medium">类型</th>
                        <th className="px-3 py-2 text-left font-medium">必填</th>
                        <th className="px-3 py-2 text-left font-medium">说明</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {fields.map((f) => (
                        <tr key={f.name}>
                          <td className="px-3 py-2 font-mono text-xs">{f.name}</td>
                          <td className="px-3 py-2 font-mono text-xs text-muted-foreground">{f.type}</td>
                          <td className="px-3 py-2">
                            <Badge variant={f.required ? 'destructive' : 'secondary'}>{f.required ? '必填' : '选填'}</Badge>
                          </td>
                          <td className="px-3 py-2 text-xs">{cleanFieldDesc(f.description)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </TabsContent>

            <TabsContent value="changes" className="mt-5">
              {linkedChanges.length === 0 ? (
                <div className="rounded-md border border-dashed p-6 text-center text-xs leading-5 text-muted-foreground">
                  还没有与该接口关联的变更记录。
                </div>
              ) : (
                <div className="space-y-2">
                  {linkedChanges.slice(0, showAllChanges ? linkedChanges.length : 20).map((c) => (
                    <button
                      key={c.id}
                      onClick={() => projectCode && navigate(`${base}/changes?open=${encodeURIComponent(c.changeNo)}`, { state: { backLabel: `返回接口 ${record.interfaceId}` } })}
                      className="group flex w-full items-start gap-2.5 rounded-lg border bg-card p-3 text-left transition-colors hover:border-primary/40 hover:bg-primary/[0.03]"
                    >
                      <GitCommitHorizontal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[11px] font-medium text-primary">{c.changeNo}</span>
                          <Badge variant={changeTypeVariant[c.changeType]} className="px-1.5 py-0 text-[10px]">{c.changeType}</Badge>
                          <span className="text-[11px] text-muted-foreground">{formatDateTime(c.createdAt)}</span>
                        </span>
                        <span className="mt-1 block text-[13px] font-medium leading-5">{c.summary}</span>
                      </span>
                      <ChevronRight className="mt-1 h-3.5 w-3.5 shrink-0 text-muted-foreground/40 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                    </button>
                  ))}
                  {linkedChanges.length > 20 && (
                    <div className="pt-1 text-center">
                      <button
                        type="button"
                        onClick={() => setShowAllChanges((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-md border border-dashed px-2.5 py-1 text-[11px] font-medium text-primary transition-colors hover:bg-primary/5"
                      >
                        {showAllChanges ? (
                          <><ChevronUp className="h-3 w-3" /> 收起，只看最近 20 条</>
                        ) : (
                          <><ChevronDown className="h-3 w-3" /> 展开全部 {linkedChanges.length} 条关联变更</>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </div>
      </DialogContent>
    </Dialog>
  );
}
