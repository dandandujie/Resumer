// 第三方许可与版权声明（assets/licenses）必须随应用分发：在 lib/license-assets.ts 里逐个导入，打包时才会带上。
// 用法：node nsh/tools/licenses.mjs（assets/licenses 里增删文件后重新运行）。
import { readdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const names = (await readdir(join(here, '../assets/licenses'))).sort();
await writeFile(
  join(here, '../lib/license-assets.ts'),
  '// 由 tools/licenses.mjs 生成，勿手改。\n' +
    names.map((name, index) => `import license${index} from "../assets/licenses/${name}?url";`).join('\n') +
    '\n\n/** 随应用分发的第三方许可与版权声明：文件名 → 资源地址。 */\n' +
    `export const LICENSES: Record<string, string> = {\n${names.map((name, index) => `  ${JSON.stringify(name)}: license${index},`).join('\n')}\n};\n`,
);
console.log(`登记了 ${names.length} 份许可文件`);
