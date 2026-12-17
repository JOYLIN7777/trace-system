/**
 * 业务功能页面截图：进入项目内任一页面时自动抓取当前主内容区，按「项目 + 路由」归档。
 * - 截图存在浏览器本地并同步到服务端（与项目档案同一套同步通道）；
 * - 带 data-shot-ignore 的节点不会被截进去，避免截图面板自我嵌套；
 * - 抓取失败（浏览器策略、CSS 不兼容等）时静默跳过，不影响业务页面。
 */
import { flushNow } from '@/lib/sync';

export const PAGE_SHOTS_KEY = 'trace-page-shots';

export interface PageShot {
  key: string;
  projectCode: string;
  route: string;
  title: string;
  image: string;
  capturedAt: string;
}

type ShotMap = Record<string, PageShot>;

const PAGE_TITLES: Array<[RegExp, string]> = [
  [/^\/projects\/[^/]+\/?$/, '项目概览'],
  [/\/guide\/?$/, '8步导读'],
  [/\/glossary\/?$/, '术语表'],
  [/\/flows\/?$/, '业务链路'],
  [/\/interfaces\/?$/, '接口档案'],
  [/\/changes\/?$/, '变更记录'],
  [/\/architecture\/?$/, '系统架构'],
  [/\/code\/?$/, '源码线索'],
  [/\/setup\/?$/, '本地启动'],
  [/\/ops\/?$/, '运维手册'],
];

export function pageTitleOf(route: string): string {
  for (const [re, title] of PAGE_TITLES) {
    if (re.test(route)) return title;
  }
  return route.split('/').filter(Boolean).pop() ?? '页面';
}

export function shotKey(projectCode: string, route: string): string {
  return `${projectCode}|${route}`;
}

function readShots(): ShotMap {
  try {
    const raw = localStorage.getItem(PAGE_SHOTS_KEY);
    const obj = raw ? JSON.parse(raw) : {};
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? (obj as ShotMap) : {};
  } catch {
    return {};
  }
}

function writeShots(map: ShotMap) {
  localStorage.setItem(PAGE_SHOTS_KEY, JSON.stringify(map));
  void flushNow([PAGE_SHOTS_KEY]);
  window.dispatchEvent(new CustomEvent('trace-page-shots-changed'));
}

export function getPageShot(projectCode: string, route: string): PageShot | null {
  return readShots()[shotKey(projectCode, route)] ?? null;
}

export function listPageShots(projectCode: string): PageShot[] {
  return Object.values(readShots())
    .filter((s) => s.projectCode === projectCode)
    .sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
}

export function deletePageShot(key: string) {
  const map = readShots();
  if (map[key]) {
    delete map[key];
    writeShots(map);
  }
}

export function clearProjectShots(projectCode: string) {
  const map = readShots();
  let changed = false;
  for (const k of Object.keys(map)) {
    if (k === projectCode || k.startsWith(`${projectCode}|`)) {
      delete map[k];
      changed = true;
    }
  }
  if (changed) writeShots(map);
}

/** 抓取一个 DOM 节点的当前可视区域，压缩后归档 */
export async function capturePageShot(
  projectCode: string,
  route: string,
  element: HTMLElement,
  title: string = pageTitleOf(route),
): Promise<PageShot> {
  const { default: html2canvas } = await import('html2canvas');
  const canvas = await html2canvas(element, {
    backgroundColor: '#ffffff',
    scale: 1,
    useCORS: true,
    logging: false,
    ignoreElements: (el) => Boolean(el.closest?.('[data-shot-ignore]')),
    width: element.clientWidth,
    height: element.clientHeight,
    windowWidth: element.scrollWidth,
    windowHeight: element.scrollHeight,
  });
  const maxWidth = 960;
  let output = canvas;
  if (canvas.width > maxWidth) {
    const scaled = document.createElement('canvas');
    scaled.width = maxWidth;
    scaled.height = Math.max(1, Math.round((canvas.height * maxWidth) / canvas.width));
    const ctx = scaled.getContext('2d');
    if (ctx) {
      ctx.drawImage(canvas, 0, 0, scaled.width, scaled.height);
      output = scaled;
    }
  }
  const shot: PageShot = {
    key: shotKey(projectCode, route),
    projectCode,
    route,
    title,
    image: output.toDataURL('image/jpeg', 0.72),
    capturedAt: new Date().toISOString(),
  };
  const map = readShots();
  map[shot.key] = shot;
  writeShots(map);
  return shot;
}
