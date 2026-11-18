import { CJK_FONTS, LATIN_FONTS } from './theme-config';
import type { ResolvedTheme } from '../types/resume';

const BUNDLED_NAMES: Record<string, string> = {
  'Reseumer Hei': 'Noto Sans SC',
  'Reseumer Song': 'Noto Serif CJK SC',
  'Reseumer Kai': 'LXGW WenKai Lite',
};

/** 按预览的 CSS 顺序寻找本机字体，避免 Word 写入一个预览实际未使用的首选字体名。 */
export async function resolveAvailableFont(
  stack: string,
  fallback: string,
  available: (family: string) => Promise<boolean>,
): Promise<string> {
  for (const token of stack.split(',')) {
    const family = token.trim().replace(/^['"]|['"]$/g, '');
    if (BUNDLED_NAMES[family]) return BUNDLED_NAMES[family];
    if (await available(family)) return family;
  }
  return fallback;
}

/** 当前主题与各字体方案写入 Word 的字体名；available 判断某个字体族本机是否已安装。 */
export async function resolveExportOfficeFonts(
  theme: Pick<ResolvedTheme, 'fontScheme' | 'latinFont'>,
  available: (family: string) => Promise<boolean>,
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
