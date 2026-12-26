import { stripFollowUpBlock } from '@/lib/followUps';

/** 截掉末尾未闭合或不完整的 [[client_action...]] / ```client_action... 控制标记尾巴 */
function cutTrailingPartialControl(text: string): string {
  let s = text;
  const bracketIdx = s.lastIndexOf('[[');
  if (bracketIdx >= 0) {
    const tail = s.slice(bracketIdx);
    const openTag = '[[client_action';
    const closeTag = '[[/client_action';
    const looksLikeControl =
      openTag.startsWith(tail) || tail.startsWith(openTag) ||
      closeTag.startsWith(tail) || tail.startsWith(closeTag);
    if (looksLikeControl && !tail.includes('[[/client_action]]')) {
      s = s.slice(0, bracketIdx).replace(/\s+$/, '');
    }
  }
  const fenceIdx = s.lastIndexOf('```');
  if (fenceIdx >= 0) {
    const tail = s.slice(fenceIdx);
    const fenceTag = '```client_action';
    if (fenceTag.startsWith(tail) || tail.startsWith(fenceTag)) {
      s = s.slice(0, fenceIdx).replace(/\s+$/, '');
    }
  }
  return s;
}

/** 最终回答清洗：剥离推荐追问块、client_action 块（含未闭合尾巴）与历史遗留系统提示行 */
export function cleanAnswerText(raw: string): string {
  let s = String(raw || '').replace(/\r\n?/g, '\n');
  s = stripFollowUpBlock(s);
  s = s
    .replace(/\[\[client_action\]\][\s\S]*?\[\[\/client_action\]\]/g, '')
    .replace(/```client_action[\s\S]*?```/g, '')
    .replace(/\[\[\/client_action\]\]/g, '');
  s = cutTrailingPartialControl(s);
  s = s.replace(/^[ \t]*\[系统提示：回答引用了未检索到的编号[^\n]*$/gm, '');
  return s.replace(/\n{3,}/g, '\n\n').trim();
}

/** 流式预览清洗：隐藏已到达的控制标记块与半截标记尾巴，尽量保留正文原有换行与空格 */
export function cleanStreamPreview(raw: string): string {
  let s = String(raw || '').replace(/\r\n?/g, '\n');
  s = s
    .replace(/\[\[client_action\]\][\s\S]*?\[\[\/client_action\]\]/g, '')
    .replace(/```client_action[\s\S]*?```/g, '');
  s = stripFollowUpBlock(s);
  return cutTrailingPartialControl(s);
}

/**
 * 把平台下发的 open_page target 解析成 trace-system 真实站内路由与查询参数。
 * 短路径 /overview 或 / 映射到项目概览 /projects/:code（不存在 /projects/:code/overview 路由）。
 */
export function resolveProjectPath(
  target: string,
  projectCode: string | null,
): { path: string; params: URLSearchParams } | null {
  const raw = String(target || '').trim();
  if (!raw) return null;
  const splitTarget = (s: string) => {
    const qIdx = s.indexOf('?');
    const rawPath = (qIdx >= 0 ? s.slice(0, qIdx) : s).split('#')[0].trim();
    const query = (qIdx >= 0 ? s.slice(qIdx + 1) : '').split('#')[0];
    return { rawPath, params: new URLSearchParams(query) };
  };

  if (raw.startsWith('/projects/')) {
    const { rawPath, params } = splitTarget(raw);
    return rawPath ? { path: rawPath, params } : null;
  }

  if (!projectCode) return null;
  const { rawPath, params } = splitTarget(raw);
  let shortPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  if (shortPath.length > 1 && shortPath.endsWith('/')) shortPath = shortPath.slice(0, -1);
  const base = `/projects/${encodeURIComponent(projectCode)}`;
  if (shortPath === '/' || shortPath === '/overview') {
    return { path: base, params };
  }
  return { path: `${base}${shortPath}`, params };
}

const TARGET_PAGE_LABELS: Record<string, string> = {
  '/guide': '8步导读',
  '/glossary': '术语表',
  '/flows': '业务链路',
  '/interfaces': '接口档案',
  '/changes': '变更记录',
  '/architecture': '系统架构',
  '/code': '源码线索',
  '/setup': '本地启动',
  '/ops': '运维手册',
  '/inspect': '档案巡检',
};

/** open_page 目标对应的中文页面名（用于纯页面动作时的自然文案兜底） */
export function targetPageLabel(target: string, projectCode: string | null): string {
  const resolved = resolveProjectPath(target, projectCode);
  if (!resolved) return '目标';
  const base = projectCode ? `/projects/${encodeURIComponent(projectCode)}` : '';
  const sub = base && resolved.path.startsWith(base) ? resolved.path.slice(base.length) : resolved.path;
  if (!sub || sub === '/' || sub === '/overview') return '项目概览';
  const hit = Object.keys(TARGET_PAGE_LABELS).find((suffix) => sub === suffix || sub.endsWith(suffix));
  return hit ? TARGET_PAGE_LABELS[hit] : '目标';
}
