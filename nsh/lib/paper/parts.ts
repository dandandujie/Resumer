import { formatDateRange } from '../resume-date';
import { md } from '../resume-text';
import type { DateStyle } from '../theme-config';
import { cn } from '../utils';
import type { QrCodeItem, ResumeSection, SkillsContent, SummaryContent } from '../../types/resume';

/** 模板的渲染选项：交互态只用于编辑器内的预览，导出永远是非交互。 */
export interface PaperOptions {
  interactive?: boolean;
  /** 二维码条目 id → SVG，渲染前由调用方生成。 */
  qrSvgs?: Record<string, string>;
}

type Attrs = Record<string, string | number | boolean | null | undefined>;

export function esc(text: unknown): string {
  if (text == null) return '';
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** 一个 HTML 元素；值为 false / null / undefined 的属性不输出，true 输出为空属性。 */
export function el(tag: string, attrs: Attrs, ...children: (string | false | null | undefined)[]): string {
  const rendered = Object.entries(attrs)
    .filter(([, value]) => value !== false && value != null)
    .map(([name, value]) => (value === true ? ` ${name}=""` : ` ${name}="${esc(value)}"`))
    .join('');
  return `<${tag}${rendered}>${children.filter(Boolean).join('')}</${tag}>`;
}

/** 字段文本：内联标记渲染成 HTML，data-field 供编辑联动定位。 */
export const inline = (value: unknown, field?: string) => el('span', { 'data-inline-text': true, 'data-field': field }, md(value));

export const dateRange = (startDate?: string, endDate?: string | null, current = false, style: DateStyle = 'dot', lang = 'zh') =>
  inline(formatDateRange(startDate, endDate, { current, style, lang }));

/** 逗号分隔的短词列表（技术栈、技能）。 */
export const commaList = (values: string[], field: string) =>
  values.map((value, i) => el('span', {}, i > 0 && ', ', inline(value, `${field}.${i}`))).join('');

export function isSectionEmpty(section: ResumeSection): boolean {
  const content = section.content as any;
  // 缺失的 content 视为空，不能走到下面的属性访问。
  if (!content) return true;
  if (section.type === 'summary') return !(content as SummaryContent).text;
  if (section.type === 'skills') {
    const categories = (content as SkillsContent).categories;
    return !categories?.length || categories.every((cat) => !cat.skills?.length);
  }
  if ('items' in content) return !content.items?.length;
  return false;
}

/** 交互态下空模块的占位；dark 用于深色侧栏。 */
export function emptyPlaceholder(lang?: string, dark = false): string {
  return el(
    'div',
    { class: cn('rounded-md border border-dashed px-3 py-4', dark ? 'border-white/20 bg-white/5' : 'border-zinc-200 bg-zinc-50/70') },
    el('div', { class: cn('h-2.5 w-24 rounded-full', dark ? 'bg-white/25' : 'bg-zinc-200/80') }),
    el('div', { class: cn('mt-2 h-2.5 w-full max-w-[16rem] rounded-full', dark ? 'bg-white/15' : 'bg-zinc-100') }),
    el('p', { class: cn('mt-3 text-xs', dark ? 'text-white/70' : 'text-[var(--resume-body-color)]') }, lang === 'zh' ? '填写后会显示在这里' : 'Content will appear here'),
  );
}

/** 一条经历/项目/教育。交互态的悬停与活动样式由预览页按 data-item-id 施加。 */
export const itemBox = (itemId: string, className: string | undefined, ...children: (string | false | null | undefined)[]) =>
  el('div', { class: cn('item', className), 'data-item-id': itemId }, ...children);

export function avatar(src: string, avatarStyle: 'circle' | 'oneInch' = 'oneInch', size: number, className = ''): string {
  const circle = avatarStyle !== 'oneInch';
  const height = circle ? size : Math.round(size * 1.4);
  const style = `width:${size}px;height:${height}px;border-radius:${circle ? '9999px' : '4px'};object-fit:cover`;
  return `<img src="${esc(src)}" alt="" class="${esc(className)}" style="${style}"/>`;
}

export function qrCodes(items: QrCodeItem[], svgs: Record<string, string> = {}): string {
  const shown = items.filter((qr) => svgs[qr.id]);
  if (!shown.length) return '';
  return el(
    'div',
    { style: 'display:flex;flex-wrap:wrap;justify-content:center;gap:16px 24px;padding-top:4px' },
    ...shown.map((qr) =>
      el(
        'div',
        { 'data-item-id': qr.id, style: 'display:flex;flex-direction:column;align-items:center;gap:4px;width:96px' },
        el('div', { style: 'width:80px;height:80px' }, svgs[qr.id]),
        qr.label &&
          el('span', { style: 'font-size:10px;color:#6b7280;line-height:1.2;text-align:center;word-break:break-all;max-width:96px' }, inline(qr.label, 'label')),
      ),
    ),
  );
}

/** 交互态下模块左侧的拖动手柄（预览页脚本负责拖动）。 */
export const grip = (className: string) =>
  `<button type="button" data-grip aria-label="Drag to reorder" class="${className}"><svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="12" r="1"/><circle cx="9" cy="5" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="19" r="1"/></svg></button>`;

export const bullets = (values: string[] | undefined, listClass: string, itemClass?: string) =>
  values?.length ? el('ul', { class: listClass }, ...values.map((value, i) => el('li', { class: itemClass, 'data-field': `highlights.${i}` }, md(value)))) : '';
