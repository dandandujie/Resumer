// 从仓库根的 messages/*.json 生成 nsh 的 locales：文案仍只在 messages/ 维护，
// 这里仅把 next-intl 的 {name} 占位符换成 rust-i18n 的 %{name}。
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
  await writeFile(join(target, `${locale}.json`), `${JSON.stringify(convert(messages), null, 2)}\n`);
}
