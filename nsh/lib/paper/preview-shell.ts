import { INSTALL_PAPER_FONT, type PaperFont } from './font-receiver';
import { AVATAR_CSS } from './render';
import { EXPORT_TAILWIND_CSS } from './tailwind-css';

/** A4 纸在 96dpi 下的像素尺寸。 */
export const A4_WIDTH = 794;
export const A4_HEIGHT = 1123;
export const MIN_ZOOM = 10;
export const MAX_ZOOM = 150;

/** 预览页用到的应用语义色（随浅深色切换）。 */
export interface PreviewColors {
  surfaceMuted: string;
  border: string;
  textMuted: string;
  accent: string;
  accentSoft: string;
}

/** 界面 → 预览页。成批发送（JSON 数组），预览页处理完一批回一个 ack。 */
export type PreviewCommand =
  | { type: 'render'; html: string }
  | { type: 'colors'; colors: PreviewColors }
  | { type: 'zoom'; zoom: number | null }
  | {
      type: 'state';
      selected: string | null;
      activeItem: { sectionId: string; itemId: string | null } | null;
      activeField: { sectionId: string; itemId: string | null; field: string; text: string; start: number; end: number } | null;
      themeEditing: boolean;
    }
  | { type: 'measure'; id: number; html: string }
  /** 纸面要用的一份内置字体；文件很大，界面每批只发一份。 */
  | { type: 'font'; font: PaperFont };

/** 预览页 → 界面。 */
export type PreviewEvent =
  | { type: 'ready' }
  | { type: 'ack' }
  | { type: 'zoom'; zoom: number }
  | { type: 'metrics'; pageCount: number; overflow: string[] }
  | { type: 'select'; sectionId: string }
  | { type: 'activeItem'; sectionId: string; itemId: string }
  | { type: 'templatePart'; part: 'header' | 'headings' | 'body' }
  | { type: 'move'; from: string; to: string }
  | { type: 'measured'; id: number; height: number }
  | { type: 'fontError'; family: string; message: string };

const SHELL_CSS = `
html { background: var(--surface-muted); overflow-x: auto; overflow-y: scroll; scrollbar-gutter: stable; }
/* 与应用工作区同一种低对比滚动条；它占 8px 宽，纸面“适应宽度”的缩放按扣除后的宽度算。 */
::-webkit-scrollbar { width: 8px; height: 8px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: var(--border); border-radius: 999px; border: 2px solid transparent; background-clip: padding-box; }
::-webkit-scrollbar-thumb:hover { background: var(--text-muted); background-clip: padding-box; }
body { margin: 0; }
#stage { display: flex; width: max-content; min-width: 100%; justify-content: center; padding: 16px; box-sizing: border-box; }
#frame { position: relative; flex-shrink: 0; overflow: hidden; background: #fff; box-shadow: 0 0 0 1px var(--border), 0 18px 36px -18px rgba(28,26,23,.18); }
#paper { position: absolute; left: 0; top: 0; width: ${A4_WIDTH}px; min-height: ${A4_HEIGHT}px; background: #fff; transform-origin: top left; }
#probe { position: absolute; left: -10000px; top: 0; width: ${A4_WIDTH}px; visibility: hidden; }
.resume-export { width: 100%; }
[data-section-box] { transition: all .2s; cursor: pointer; padding: 8px; margin-left: -8px; margin-right: -8px; border-radius: 8px; }
[data-section-box]:hover { background: #fafafa; }
[data-section-box][data-selected] { background: color-mix(in srgb, var(--accent) 5%, transparent); box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 20%, transparent); }
[data-zone="dark"] [data-section-box]:hover { background: rgba(255,255,255,.06); }
#paper .item { margin-left: -4px; margin-right: -4px; padding-left: 4px; padding-right: 4px; border-radius: 4px; transition: box-shadow .15s; }
#paper .item:hover { box-shadow: 0 0 0 1px var(--border); }
#paper .item[data-active] { box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 70%, transparent); background: color-mix(in srgb, var(--accent-soft) 10%, transparent); }
[data-grip] { border: 0; background: none; touch-action: none; }
[data-grip]:hover { color: var(--accent); }
[data-dragging] { position: relative; z-index: 50; opacity: .6; }
[data-drop-target] { box-shadow: 0 -2px 0 0 var(--accent); }
[data-editing] { outline: 1.5px solid rgba(230,101,32,.75); outline-offset: 2px; border-radius: 2px; background-color: rgba(230,101,32,.22); transition: background-color 120ms ease; }
::highlight(resume-editing-selection) { background-color: rgba(230,101,32,.34); }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; scroll-behavior: auto !important; } }
`;

// 预览页脚本：接收纸面 HTML 与编辑状态，回报点选、拖动排序、缩放与分页信息。
const SHELL_SCRIPT = String.raw`
(function () {
  var A4_WIDTH = ${A4_WIDTH}, A4_HEIGHT = ${A4_HEIGHT}, STAGE_PADDING = 32, DRAG_DISTANCE = 6;
  var paper = document.getElementById('paper'), frame = document.getElementById('frame'), probe = document.getElementById('probe');
  var manualZoom = null, reportedZoom = -1, state = null, lastFieldKey = '', lastItemKey = '';
  var smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  function send(message) { window.nsh.postMessage(JSON.stringify(message)); }
  function scale() { return reportedZoom / 100; }
  function reveal(node) { node.scrollIntoView({ block: 'nearest', behavior: smooth ? 'smooth' : 'auto' }); }
  ${INSTALL_PAPER_FONT}

  // 默认完整展示纸张；手动缩放不改变导出字号。只按视口宽度计算，纸张高度不反过来驱动缩放。
  function layout() {
    var available = document.documentElement.clientWidth;
    var fit = Math.min(100, Math.max(${MIN_ZOOM}, Math.floor((available - STAGE_PADDING) / A4_WIDTH * 100)));
    var zoom = manualZoom === null ? fit : manualZoom;
    paper.style.transform = 'scale(' + zoom / 100 + ')';
    frame.style.width = A4_WIDTH * zoom / 100 + 'px';
    frame.style.height = paper.offsetHeight * zoom / 100 + 'px';
    if (zoom !== reportedZoom) { reportedZoom = zoom; send({ type: 'zoom', zoom: zoom }); }
  }

  function metrics() {
    var content = paper.querySelector('[data-theme-scope] > div');
    var height = content ? content.offsetHeight : 0;
    var top = paper.getBoundingClientRect().top, overflow = [];
    paper.querySelectorAll('[data-section-id]').forEach(function (section) {
      var heading = section.querySelector('[data-section-heading]');
      if (heading && (section.getBoundingClientRect().bottom - top) / scale() > A4_HEIGHT) overflow.push(heading.textContent);
    });
    send({ type: 'metrics', pageCount: Math.max(1, Math.ceil(height / A4_HEIGHT)), overflow: overflow });
  }

  function sectionOf(id) { return paper.querySelector('[data-section-id="' + CSS.escape(id) + '"]'); }

  function fieldElement(field) {
    var section = sectionOf(field.sectionId);
    var scope = field.itemId && section ? section.querySelector('[data-item-id="' + CSS.escape(field.itemId) + '"]') : section;
    if (!scope) return null;
    // 'highlights.2' 找不到单独一行时退回整个列表（如技术栈渲染成一行逗号串）。
    var keys = [field.field, field.field.replace(/\.\d+$/, '')];
    for (var i = 0; i < keys.length; i++) {
      var found = scope.querySelector('[data-field~="' + CSS.escape(keys[i]) + '"]');
      if (found) return found;
    }
    return null;
  }

  // 预览文字是字段纯文本去掉换行、列表符号与行首尾空白后的子序列：顺序贪心对齐。
  function selectionRange(element, text, start, end) {
    var nodes = [], walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) nodes.push(walker.currentNode);
    if (!nodes.length) return null;
    var index = 0, offset = 0, from = null;
    for (var i = 0; i <= end; i++) {
      while (index < nodes.length - 1 && offset >= nodes[index].data.length) { index++; offset = 0; }
      var point = [nodes[index], Math.min(offset, nodes[index].data.length)];
      if (i === start) from = point;
      if (i === end) {
        if (!from) return null;
        var range = document.createRange();
        range.setStart(from[0], from[1]);
        range.setEnd(point[0], point[1]);
        return range;
      }
      if (nodes[index].data[offset] === text[i]) offset++;
    }
    return null;
  }

  function applyState() {
    if (!state) return;
    paper.toggleAttribute('data-theme-editing', state.themeEditing);
    paper.querySelectorAll('[data-selected]').forEach(function (node) { node.removeAttribute('data-selected'); });
    var selected = state.selected && sectionOf(state.selected);
    var box = selected && (selected.matches('[data-section-box]') ? selected : selected.querySelector('[data-section-box]'));
    if (box) box.setAttribute('data-selected', '');

    paper.querySelectorAll('.item[data-active]').forEach(function (node) { node.removeAttribute('data-active'); });
    var active = state.activeItem, itemKey = active && active.itemId ? active.sectionId + '/' + active.itemId : '';
    var section = active && sectionOf(active.sectionId);
    var item = itemKey && section ? section.querySelector('.item[data-item-id="' + CSS.escape(active.itemId) + '"]') : null;
    if (item) {
      item.setAttribute('data-active', '');
      if (itemKey !== lastItemKey) reveal(item);
    }
    lastItemKey = itemKey;

    paper.querySelectorAll('[data-editing]').forEach(function (node) { node.removeAttribute('data-editing'); });
    if (window.CSS && CSS.highlights) CSS.highlights.delete('resume-editing-selection');
    var field = state.activeField;
    if (!field) { lastFieldKey = ''; return; }
    var element = fieldElement(field);
    if (!element) return;
    element.setAttribute('data-editing', '');
    var fieldKey = field.sectionId + '/' + field.itemId + '/' + field.field;
    if (fieldKey !== lastFieldKey) { lastFieldKey = fieldKey; reveal(element); }
    // 一个元素只承载这一个字段时才能逐字对齐；合并显示的只描整块。
    if (window.CSS && CSS.highlights && element.dataset.field === field.field && field.end > field.start) {
      var range = selectionRange(element, field.text, field.start, field.end);
      if (range) CSS.highlights.set('resume-editing-selection', new Highlight(range));
    }
  }

  window.addEventListener('message', function (event) {
    JSON.parse(event.data).forEach(handle);
    send({ type: 'ack' });
  });
  function handle(message) {
    if (message.type === 'render') { paper.innerHTML = message.html; layout(); applyState(); metrics(); }
    else if (message.type === 'state') { state = message; applyState(); }
    else if (message.type === 'zoom') { manualZoom = message.zoom; layout(); }
    else if (message.type === 'colors') {
      var root = document.documentElement.style;
      root.setProperty('--surface-muted', message.colors.surfaceMuted);
      root.setProperty('--border', message.colors.border);
      root.setProperty('--text-muted', message.colors.textMuted);
      root.setProperty('--accent', message.colors.accent);
      root.setProperty('--accent-soft', message.colors.accentSoft);
    } else if (message.type === 'font') {
      // 装好后纸面自己重排，尺寸变了会经 ResizeObserver 重新报分页。
      installPaperFont(message.font, function (error) { if (error) send({ type: 'fontError', family: message.font.family, message: error }); });
    } else if (message.type === 'measure') {
      probe.innerHTML = message.html;
      var content = probe.querySelector('[data-theme-scope] > div');
      send({ type: 'measured', id: message.id, height: content ? content.offsetHeight : 0 });
      probe.innerHTML = '';
    }
  }
  window.addEventListener('resize', layout);
  new ResizeObserver(function () { layout(); metrics(); }).observe(paper);

  var suppressClick = false;
  paper.addEventListener('click', function (event) {
    if (suppressClick) { suppressClick = false; return; }
    var target = event.target;
    if (state && state.themeEditing) {
      var part = target.closest('[data-personal-heading], [data-personal-contacts], [data-modern-heading], [data-modern-contacts]') ? 'header' : target.closest('h2,h3') ? 'headings' : 'body';
      send({ type: 'templatePart', part: part });
      return;
    }
    var section = target.closest('[data-section-id]');
    if (!section || !target.closest('[data-section-box]')) return;
    var item = target.closest('.item[data-item-id]');
    if (item) send({ type: 'activeItem', sectionId: section.dataset.sectionId, itemId: item.dataset.itemId });
    send({ type: 'select', sectionId: section.dataset.sectionId });
  }, true);

  // 拖动手柄调整模块顺序：只在同一栏内移动，松手时告诉界面"把谁移到谁的位置"。
  paper.addEventListener('pointerdown', function (event) {
    var handle = event.target.closest('[data-grip]');
    if (!handle) return;
    var dragged = handle.closest('[data-section-id]');
    var siblings = Array.prototype.filter.call(dragged.parentNode.children, function (node) { return node.querySelector && node.querySelector('[data-grip]'); });
    var startY = event.clientY, moved = false, over = null;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    function onMove(e) {
      var dy = e.clientY - startY;
      if (!moved && Math.abs(dy) < DRAG_DISTANCE) return;
      moved = true;
      dragged.setAttribute('data-dragging', '');
      dragged.style.transform = 'translateY(' + dy / scale() + 'px)';
      if (over) over.removeAttribute('data-drop-target');
      over = null;
      for (var i = 0; i < siblings.length; i++) {
        var rect = siblings[i].getBoundingClientRect();
        if (siblings[i] !== dragged && e.clientY >= rect.top && e.clientY <= rect.bottom) over = siblings[i];
      }
      if (over) over.setAttribute('data-drop-target', '');
    }
    function onUp() {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      dragged.removeAttribute('data-dragging');
      dragged.style.transform = '';
      if (over) over.removeAttribute('data-drop-target');
      suppressClick = moved;
      if (over) send({ type: 'move', from: dragged.dataset.sectionId, to: over.dataset.sectionId });
    }
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
  });

  send({ type: 'ready' });
})();
`;

/** 编辑器预览的宿主页面：加载一次，此后纸面内容与编辑状态都经消息更新，保留滚动位置。 */
export function previewShell(colors: PreviewColors): string {
  const variables = `--surface-muted:${colors.surfaceMuted};--border:${colors.border};--text-muted:${colors.textMuted};--accent:${colors.accent};--accent-soft:${colors.accentSoft}`;
  return (
    `<!DOCTYPE html><html style="${variables}"><head><meta charset="UTF-8">` +
    `<style>${EXPORT_TAILWIND_CSS}</style><style>${SHELL_CSS}${AVATAR_CSS}</style></head>` +
    `<body><div id="stage"><div id="frame"><div id="paper" class="resume-export"></div></div></div><div id="probe" class="resume-export"></div>` +
    `<script>${SHELL_SCRIPT}</script></body></html>`
  );
}
