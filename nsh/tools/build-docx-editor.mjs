// 构建原文档（DOCX）编辑页：把 web/docx-editor 打成单个 HTML（脚本、样式与排版引擎内联），
// 连同它运行时要取的字体放进 assets/docx-editor，并生成 lib/docx-assets.ts 登记这些文件。
// 用法：node nsh/tools/build-docx-editor.mjs（升级 @docx-editor.dev/* 或改动 web/docx-editor 后重新运行）。
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { build } from 'vite';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../web/docx-editor');
const staging = join(root, 'dist');
const target = join(here, '../assets/docx-editor');
const PAGE = 'editor.html';
/** 编辑页运行时按文件名向界面索取的文件：字体。 */
const isRuntimeAsset = (name) => /\.(ttf|otf)$/.test(name);

await build({
  configFile: false,
  root,
  base: './',
  logLevel: 'warn',
  plugins: [react()],
  // 编译不读 tsconfig（它们只用于类型检查）：否则 vite 会为从 lib/ 引入的 docx-bridge.ts 去找最近的 tsconfig，
  // 而那一份继承 `nsh check` 生成的 .nsh/tsconfig.json，新检出的仓库里没有它。
  esbuild: { tsconfigRaw: '{}' },
  build: {
    outDir: staging,
    emptyOutDir: true,
    cssCodeSplit: false,
    // 排版引擎的 wasm 内联进脚本：引擎模块一加载就要读它，那时还没法向界面索取。
    // 字体保持为独立文件、沿用原名，编辑页用到时按文件名索取。
    assetsInlineLimit: (file) => file.endsWith('.wasm'),
    modulePreload: false,
    rollupOptions: { output: { inlineDynamicImports: true, entryFileNames: 'app.js', assetFileNames: '[name][extname]' } },
  },
});

const files = await readdir(staging);
// 把构建出的 index.html 里对脚本与样式文件的引用换成内联内容；内联的文字里不能出现会提前结束标签的序列。
const inline = async (name, close) => (await readFile(join(staging, name), 'utf8')).replaceAll(`</${close}`, `<\\/${close}`);
let page = await readFile(join(staging, 'index.html'), 'utf8');
const references = [
  [/<script type="module"[^>]*\ssrc="\.\/(app\.js)"><\/script>/, 'script', (code) => `<script type="module">${code}</script>`],
  [/<link rel="stylesheet"[^>]*\shref="\.\/([^"]+\.css)">/, 'style', (code) => `<style>${code}</style>`],
];
for (const [pattern, close, wrap] of references) {
  const match = pattern.exec(page);
  if (!match) throw new Error(`构建出的 index.html 里没有找到 ${pattern}`);
  const content = wrap(await inline(match[1], close));
  // 用函数作替换值：内联内容里的 $ 不被当作替换记号。
  page = page.replace(match[0], () => content);
}

await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });
await writeFile(join(target, PAGE), page);
const assets = files.filter(isRuntimeAsset).sort();
for (const name of assets) await copyFile(join(staging, name), join(target, name));
await rm(staging, { recursive: true, force: true });

// lib/docx-assets.ts 是这些文件的唯一登记处：导入了才会随应用分发。
const variable = (index) => `asset${index}`;
await writeFile(
  join(here, '../lib/docx-assets.ts'),
  '// 由 tools/build-docx-editor.mjs 生成，勿手改。\n' +
    `import page from "../assets/docx-editor/${PAGE}?url";\n` +
    assets.map((name, index) => `import ${variable(index)} from "../assets/docx-editor/${name}?url";`).join('\n') +
    '\n\n/** 编辑页（单个 HTML）的地址。 */\nexport const DOCX_PAGE = page;\n' +
    '/** 编辑页按文件名索取的字体。 */\n' +
    `export const DOCX_ASSETS: Record<string, string> = {\n${assets.map((name, index) => `  ${JSON.stringify(name)}: ${variable(index)},`).join('\n')}\n};\n`,
);
console.log(`${PAGE} ${(page.length / 1024 / 1024).toFixed(2)} MB，随附 ${assets.length} 个文件`);
