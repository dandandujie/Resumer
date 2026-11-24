// 从仓库根的 messages/*.json 生成 nsh 的 locales：文案仍只在 messages/ 维护，
// 这里把 next-intl 的 {name} 占位符换成 rust-i18n 的 %{name}，并加一个 locale 键标出这份译文的语言
// （界面用 t("locale") 得知当前实际显示的是哪种语言，见 lib/locale.ts）。
// 用法：node nsh/tools/locales.mjs（messages 变更后重新运行）。
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, '../../messages');
const target = join(here, '../locales');
await mkdir(target, { recursive: true });

const convert = (value) =>
  typeof value === 'string'
    ? value.replace(/\{(\w+)\}/g, '%{$1}')
    : Object.fromEntries(Object.entries(value).map(([key, child]) => [key, convert(child)]));

for (const locale of ['zh', 'en']) {
  const messages = JSON.parse(await readFile(join(source, `${locale}.json`), 'utf8'));
  await writeFile(join(target, `${locale}.json`), `${JSON.stringify({ locale, ...convert(messages) }, null, 2)}\n`);
}
