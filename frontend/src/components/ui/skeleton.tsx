import { cn } from '@/lib/utils';

/** 骨架屏：数据加载态占位 */
function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('skeleton h-4 w-full', className)} {...props} />;
}

export { Skeleton };
