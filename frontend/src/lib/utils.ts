import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** 合并className，处理Tailwind类名冲突（shadcn/ui标准工具） */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** 格式化日期时间 */
export function formatDateTime(value: string | Date): string {
  let d: Date;
  if (typeof value === 'string') {
    // 兼容历史数据：GitHub 导入曾把 ISO 截成无时区 "YYYY-MM-DDTHH:mm:ss"（实际是 UTC），
    // 直接 new Date() 会当成本地时间导致与其他来源差 8 小时。这里按 UTC 解析后统一转本地。
    const noTzIso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(value);
    d = noTzIso ? new Date(`${value}Z`) : new Date(value);
  } else {
    d = value;
  }
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

/** 相对时间（如"3天前"） */
export function relativeTime(value: string | Date): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  const diff = Date.now() - d.getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min}分钟前`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour}小时前`;
  const day = Math.floor(hour / 24);
  if (day < 30) return `${day}天前`;
  return formatDateTime(d).split(' ')[0];
}
