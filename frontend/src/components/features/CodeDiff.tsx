import { useEffect, useRef } from 'react';
import { MergeView } from '@codemirror/merge';
import { basicSetup } from 'codemirror';
import { EditorView, lineNumbers, highlightActiveLine } from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import { javascript } from '@codemirror/lang-javascript';
import { java } from '@codemirror/lang-java';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';

/**
 * 通用代码对比组件：基于CodeMirror 6官方MergeView。
 * 能力：并排对比、同步滚动、行号、语法高亮、差异高亮、可折叠未改动区域、只读。
 * 真实场景应传commit diff；这里传改动前后文本，MergeView自动计算差异。
 */
const lightHighlight = HighlightStyle.define([
  { tag: tags.keyword, color: '#7c3aed' },
  { tag: tags.comment, color: '#94a3b8', fontStyle: 'italic' },
  { tag: tags.string, color: '#059669' },
  { tag: tags.number, color: '#ea580c' },
  { tag: tags.function(tags.variableName), color: '#2563eb' },
  { tag: tags.definition(tags.variableName), color: '#2563eb' },
  { tag: tags.typeName, color: '#0891b2' },
  { tag: tags.propertyName, color: 'hsl(215 60% 35%)' },
]);

/** 浅色主题：与全局设计语言一致（浅底深字） */
const lightTheme = EditorView.theme({
  '&': { backgroundColor: '#ffffff', color: '#1e293b', fontSize: '12px' },
  '.cm-content': { fontFamily: 'JetBrains Mono, Consolas, monospace', padding: '8px 0' },
  '.cm-gutters': { backgroundColor: '#f8fafc', color: '#94a3b8', border: 'none' },
  '.cm-activeLine': { backgroundColor: '#f1f5f9' },
  '.cm-activeLineGutter': { backgroundColor: '#f1f5f9' },
  '.cm-scroller': { lineHeight: '1.6' },
  '.cm-merge-a .cm-changedLine': { backgroundColor: '#fef2f2' },
  '.cm-merge-b .cm-changedLine': { backgroundColor: '#f0fdf4' },
}, { dark: false });

/** 根据文件扩展名选择语言扩展 */
function langExtension(fileName: string) {
  if (/\.(jsx?|tsx?|mjs)$/.test(fileName)) return javascript({ typescript: /tsx?$/.test(fileName), jsx: /jsx?$/.test(fileName) });
  if (/\.java$/.test(fileName)) return java();
  return [];
}

export function CodeDiff({
  before,
  after,
  fileName,
  height = 420,
}: {
  before: string;
  after: string;
  fileName: string;
  height?: number;
}) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!hostRef.current) return;
    const lang = langExtension(fileName);
    // 两侧均只读：追溯场景是查看历史改动，不在此编辑
    const readOnly = [EditorView.editable.of(false), EditorState.readOnly.of(true)];

    const view = new MergeView({
      a: {
        doc: before,
        extensions: [basicSetup, lineNumbers(), highlightActiveLine(), lang, lightTheme, syntaxHighlighting(lightHighlight), ...readOnly],
      },
      b: {
        doc: after,
        extensions: [basicSetup, lineNumbers(), highlightActiveLine(), lang, lightTheme, syntaxHighlighting(lightHighlight), ...readOnly],
      },
      parent: hostRef.current,
      gutter: true,       // 显示差异标记与折叠按钮
      highlightChanges: true,
      collapseUnchanged: { margin: 2, minSize: 3 },
    });

    return () => view.destroy();
  }, [before, after, fileName]);

  return (
    <div
      ref={hostRef}
      className="overflow-hidden rounded-md border bg-white [&_.cm-editor]:h-full [&_.cm-scroller]:overflow-auto"
      style={{ height }}
    />
  );
}
