import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Loader2, CheckCircle2, AlertCircle, ArrowRight, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useImportTaskStore } from '@/stores/importTask';

/**
 * 导入任务浮窗：固定在右下角，弹框关闭/切Tab后仍显示进度，
 * 完成后提示是否打开刚导入的项目。
 */
export function ImportTaskToast() {
  const { task, dismiss } = useImportTaskStore();
  const navigate = useNavigate();

  const done = task?.phase === 'done';
  const error = task?.phase === 'error';

  return (
    <AnimatePresence>
      {task && (
        <motion.div
          initial={{ opacity: 0, y: 24, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 16, scale: 0.96 }}
          transition={{ duration: 0.2 }}
          className="fixed bottom-5 right-5 z-[60] w-[340px] rounded-xl border bg-card p-4 shadow-popover"
        >
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 shrink-0">
              {done ? (
                <CheckCircle2 className="h-5 w-5 text-success" />
              ) : error ? (
                <AlertCircle className="h-5 w-5 text-destructive" />
              ) : (
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold">
                {done ? '导入完成' : error ? '导入遇到问题' : '正在导入项目'}
              </div>
              <div className="mt-0.5 truncate text-[11px] text-muted-foreground">{task.projectName}</div>
              <div className="mt-1 text-[11px] leading-5 text-muted-foreground">{task.message}</div>

              {!done && !error && (
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                  <motion.div
                    className="h-full rounded-full bg-primary"
                    animate={{ width: `${task.progress}%` }}
                    transition={{ duration: 0.3 }}
                  />
                </div>
              )}

              {done && (
                <div className="mt-3 flex gap-2">
                  <Button
                    size="sm"
                    className="h-8 flex-1 gap-1 text-[11px]"
                    onClick={() => {
                      navigate(`/projects/${task.projectCode}`);
                      dismiss();
                    }}
                  >
                    打开项目 <ArrowRight className="h-3 w-3" />
                  </Button>
                  <Button size="sm" variant="outline" className="h-8 text-[11px]" onClick={dismiss}>
                    稍后
                  </Button>
                </div>
              )}
              {error && (
                <Button size="sm" variant="outline" className="mt-3 h-8 text-[11px]" onClick={dismiss}>
                  知道了
                </Button>
              )}
            </div>
            {!done && !error && (
              <button onClick={dismiss} className="text-muted-foreground transition-colors hover:text-foreground" title="隐藏进度">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
