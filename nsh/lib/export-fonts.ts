import { CJK_FONTS, isFontSchemeId, LATIN_FONTS, resolveTheme } from './theme-config';
import type { ResolvedTheme, Resume } from '../types/resume';

/** 随应用分发的中文字体：纸面 CSS 里的族名 → 写进 Word 的字体名。 */
const BUNDLED_NAMES = {
  'Reseumer Hei': 'Noto Sans SC',
  'Reseumer Song': 'Noto Serif CJK SC',
  'Reseumer Kai': 'LXGW WenKai Lite',
} as const;
export type BundledFamily = keyof typeof BUNDLED_NAMES;
const isBundled = (family: string): family is BundledFamily => family in BUNDLED_NAMES;

type Available = (family: string) => Promise<boolean>;

/** 按 CSS 的顺序走一条字体栈，找出实际生效的那个：先遇到内置字体就是它，先遇到本机已装的就是那个；都没有为 null。 */
async function firstUsable(stack: string, available: Available): Promise<{ bundled: BundledFamily } | { installed: string } | null> {
  for (const token of stack.split(',')) {
    const family = token.trim().replace(/^['"]|['"]$/g, '');
    if (isBundled(family)) return { bundled: family };
    if (await available(family)) return { installed: family };
  }
  return null;
}

/** 按预览的 CSS 顺序寻找本机字体，避免 Word 写入一个预览实际未使用的首选字体名。 */
export async function resolveAvailableFont(stack: string, fallback: string, available: Available): Promise<string> {
  const usable = await firstUsable(stack, available);
  if (!usable) return fallback;
  return 'bundled' in usable ? BUNDLED_NAMES[usable.bundled] : usable.installed;
}

const INLINE_FONT = /\{\{font=([\w-]+)\}\}/g;

/**
 * 这份简历的纸面实际会用到哪些内置字体：看主题的中文字体与正文里内联指定的中文字体，
 * 各自的字体栈里排在内置字体之前的都没装时才轮到它。纸面所在的网页据此按需装入字体文件。
 */
export async function bundledFamiliesFor(resume: Pick<Resume, 'themeConfig' | 'sections'>, available: Available): Promise<BundledFamily[]> {
  const inline = [...JSON.stringify(resume.sections).matchAll(INLINE_FONT)].map((match) => match[1]);
  const schemes = new Set([resolveTheme(resume.themeConfig).fontScheme, ...inline.filter(isFontSchemeId)]);
  const usable = await Promise.all([...schemes].map((scheme) => firstUsable(CJK_FONTS[scheme].screen, available)));
  return [...new Set(usable.flatMap((hit) => (hit && 'bundled' in hit ? [hit.bundled] : [])))];
}

/** 当前主题与各字体方案写入 Word 的字体名；available 判断某个字体族本机是否已安装。 */
export async function resolveExportOfficeFonts(
  theme: Pick<ResolvedTheme, 'fontScheme' | 'latinFont'>,
  available: Available,
) {
  const resolveTable = async (table: typeof CJK_FONTS | typeof LATIN_FONTS) =>
    Object.fromEntries(await Promise.all(Object.entries(table).map(async ([id, font]) =>
      [id, await resolveAvailableFont(font.screen, font.office, available)])));
  const [cjkFontNames, latinFontNames] = await Promise.all([
    resolveTable(CJK_FONTS), resolveTable(LATIN_FONTS),
  ]);
  return {
    officeFonts: { eastAsia: cjkFontNames[theme.fontScheme], latin: latinFontNames[theme.latinFont] },
    cjkFontNames,
    latinFontNames,
  };
}
