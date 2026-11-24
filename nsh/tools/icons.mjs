// 从 lucide-react 导出界面用到的图标为 SVG：nsh 没有 DOM，图标以图片加 tintColor 的方式着色。
// 用法：node nsh/tools/icons.mjs（新增图标时在 ICONS 里登记后重新运行）。
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ICONS = [
  'file-text',
  'book-open-check',
  'library',
  'settings',
  'lock-keyhole',
  'upload',
  'plus',
  'search',
  'arrow-up-right',
  'chevron-down',
  'check',
  'x',
  'ellipsis-vertical',
  'pencil',
  'copy',
  'trash-2',
  'sparkles',
  'list',
  'layout-grid',
  'notebook-pen',
  'loader-circle',
  'wand-sparkles',
  'briefcase-business',
  'arrow-left',
  'circle-alert',
  'send',
  'undo-2',
  'redo-2',
  'download',
  'save',
  'languages',
  'spell-check',
  'ellipsis',
  'pen-line',
  'messages-square',
  'file-search',
  'history',
  'grip-vertical',
  'user',
  'briefcase',
  'graduation-cap',
  'wrench',
  'folder-kanban',
  'award',
  'layout-list',
  'github',
  'qr-code',
  'arrow-up',
  'arrow-down',
  'eye',
  'eye-off',
  'zoom-in',
  'zoom-out',
  'triangle-alert',
  'palette',
  'camera',
  'circle',
  'rectangle-vertical',
  'chevron-left',
  'chevron-right',
  'calendar-days',
  'star',
  'code-xml',
  'refresh-cw',
  'bold',
  'italic',
  'underline',
  'eraser',
  'chart-column',
  'target',
  'workflow',
  'message-square-text',
  'rotate-ccw',
  'octagon-alert',
  'chevron-up',
  'clipboard-copy',
  'file-down',
  'file-code',
  'globe',
  'text-align-start',
  'braces',
  'circle-check',
  'file-clock',
  'file-pen',
  'file-plus-corner',
  'mail',
  'mic',
  'minus',
  'shield-check',
  'lightbulb',
  'copy-plus',
  'bot',
  'brain',
  'scissors',
  'settings-2',
  'send-horizontal',
  'square',
  'clock',
  'message-square',
  'external-link',
  'audio-lines',
  'play',
  'clipboard-list',
  'bookmark-plus',
  'database',
  'archive',
  'sliders-horizontal',
  'chevrons-up-down',
  'plug-zap',
  'bell',
  'arrow-right',
  'calendar-clock',
  'alarm-clock',
  'map-pin',
  'video',
  'columns-3',
  'network',
  'hash',
  'inbox',
  'folder-open',
  'layers',
  'folder',
  'bookmark',
  'file-plus',
  'folder-plus',
  'arrow-down-a-z',
  'chevrons-down-up',
  'panel-left',
  'panel-right',
  'book-open',
  'link-2',
];
// 不取自 lucide 的图形：名字到 24×24 画布里的 SVG 内容。
const CUSTOM = {
  // 折叠行前的实心小三角（原生 details 的标记），朝右，占满画布：显示多大由用它的地方定。
  'disclosure-marker': '<path d="M1 1l22 11-22 11z" fill="#000" stroke="none"/>',
};
// 与原界面 .app-nav-item svg 的 stroke-width 一致。
const STROKE_WIDTH = 1.7;

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, '../../node_modules/lucide-react/dist/esm/icons');
const target = join(here, '../assets/icons');
await mkdir(target, { recursive: true });

const svg = (shapes) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="${STROKE_WIDTH}" stroke-linecap="round" stroke-linejoin="round">${shapes}</svg>\n`;
for (const name of ICONS) {
  const { __iconNode } = await import(pathToFileURL(join(source, `${name}.js`)).href);
  const shapes = __iconNode
    .map(([tag, { key: _key, ...attrs }]) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(' ')}/>`)
    .join('');
  await writeFile(join(target, `${name}.svg`), svg(shapes));
}
for (const [name, shapes] of Object.entries(CUSTOM)) await writeFile(join(target, `${name}.svg`), svg(shapes));

// ui/icons.ts 是图标名到资源的唯一登记处，随图标一起生成。
const NAMES = [...ICONS, ...Object.keys(CUSTOM)];
const camel = (name) => name.replace(/-(\w)/g, (_, c) => c.toUpperCase());
await writeFile(
  join(here, '../ui/icons.ts'),
  `// 由 tools/icons.mjs 生成，勿手改。\n${NAMES.map((name) => `import ${camel(name)} from "../assets/icons/${name}.svg";`).join('\n')}\n\nexport const icons = { ${NAMES.map(camel).join(', ')} };\n`,
);
