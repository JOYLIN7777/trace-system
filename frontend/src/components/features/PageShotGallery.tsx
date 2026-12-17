import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Camera, ImageIcon, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  capturePageShot, deletePageShot, listPageShots, pageTitleOf, type PageShot,
} from '@/lib/pageShots';
import { formatDateTime } from '@/lib/utils';

/**
 * 页面截图画廊：展示该项目已自动抓取的业务功能页面截图，支持重新抓取与删除。
 * 根节点带 data-shot-ignore，避免自动抓取时把画廊自身截进去。
 */
export function PageShotGallery({ projectCode }: { projectCode: string }) {
  const location = useLocation();
  const [shots, setShots] = useState<PageShot[]>([]);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<PageShot | null>(null);

  useEffect(() => {
    setShots(listPageShots(projectCode));
    const onChange = () => setShots(listPageShots(projectCode));
    window.addEventListener('trace-page-shots-changed', onChange);
    return () => window.removeEventListener('trace-page-shots-changed', onChange);
  }, [projectCode]);

  async function recapture() {
    const el = document.querySelector('main');
    if (!(el instanceof HTMLElement) || !location.pathname.startsWith('/projects/')) return;
    setBusy(true);
    try {
      await capturePageShot(projectCode, location.pathname, el, pageTitleOf(location.pathname));
      setShots(listPageShots(projectCode));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-shot-ignore>
      {shots.length === 0 ? (
        <div className="rounded-xl border border-dashed px-5 py-8 text-center">
          <ImageIcon className="mx-auto h-6 w-6 text-muted-foreground/60" />
          <p className="mt-2 text-[13px] font-medium">暂无页面截图</p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            进入该项目的任一业务页面后会自动抓取，也可点下方按钮立即抓取当前页。
          </p>
          {location.pathname.startsWith('/projects/') && (
            <Button variant="outline" size="sm" className="mt-3 h-7 gap-1 text-[11px]" disabled={busy} onClick={() => void recapture()}>
              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Camera className="h-3 w-3" />} 立即抓取当前页
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="mb-3 flex items-center gap-2 text-[11px] text-muted-foreground">
            <span>共 {shots.length} 张 · 进入页面自动抓取，7 天内不重复</span>
            {location.pathname.startsWith('/projects/') && (
              <Button variant="ghost" size="sm" className="ml-auto h-7 gap-1 px-2 text-[11px]" disabled={busy} onClick={() => void recapture()}>
                {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />} 重新抓取当前页
              </Button>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {shots.map((shot) => (
              <div key={shot.key} className="group overflow-hidden rounded-xl border bg-card">
                <button
                  onClick={() => setPreview(shot)}
                  className="block w-full overflow-hidden bg-muted/30"
                  title="点击查看大图"
                >
                  <img src={shot.image} alt={`${shot.title} 页面截图`} className="h-28 w-full object-cover object-top transition-transform group-hover:scale-[1.02]" />
                </button>
                <div className="flex items-start gap-2 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] font-medium">{shot.title}</div>
                    <div className="truncate font-mono text-[10px] text-muted-foreground" title={shot.route}>{shot.route}</div>
                    <div className="mt-0.5 text-[10px] text-muted-foreground/80">{formatDateTime(shot.capturedAt)}</div>
                  </div>
                  <button
                    onClick={() => deletePageShot(shot.key)}
                    className="shrink-0 rounded p-1 text-muted-foreground/60 transition-colors hover:bg-destructive/10 hover:text-destructive"
                    title="删除截图"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <Dialog open={!!preview} onOpenChange={(v) => !v && setPreview(null)}>
        <DialogContent className="max-h-[88vh] max-w-4xl overflow-hidden">
          <DialogHeader>
            <DialogTitle className="text-sm">
              {preview?.title} <span className="ml-2 font-mono text-[11px] font-normal text-muted-foreground">{preview?.route}</span>
            </DialogTitle>
          </DialogHeader>
          {preview && <img src={preview.image} alt={`${preview.title} 页面截图`} className="max-h-[70vh] w-full overflow-auto rounded-lg border object-contain" />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
