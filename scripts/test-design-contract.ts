import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { checkDesignContract, projectRoot } from "./check-design-contract.mjs";
assert.deepEqual(checkDesignContract(), []);
const source = (path: string) => readFileSync(resolve(projectRoot, path), "utf8");
const theme = source("nsh/theme.json");
assert(
  checkDesignContract({
    overrides: {
      "nsh/theme.json": theme.replace(
        '"app-accent": "#4169C1"',
        '"app-accent": "#00FF00"',
      ),
    },
  }).some((s) => s.includes("--app-accent")),
  "核心强调色漂移必须失败",
);
assert(
  checkDesignContract({
    overrides: {
      "nsh/theme.json": theme.replace(
        '"radius-panel": "14px"',
        '"radius-panel": "4px"',
      ),
    },
  }).some((s) => s.includes("面板圆角")),
  "尺度漂移必须失败",
);
assert(
  checkDesignContract({
    overrides: {
      "nsh/App.tsx": source("nsh/App.tsx").replace("`font-[${Sora}]`", '""'),
    },
  }).some((s) => s.includes("应用字体")),
  "字体替换必须失败",
);
const page = "nsh/screens/design-guard-fixture.tsx";
assert(
  checkDesignContract({ extraFiles: [page], overrides: { [page]: 'import { Select } from "nsh/base";' } }).some(s => s.includes("共享 Select")),
  "业务页不得绕开共享选择器直接使用基础选择器",
);
assert(
  checkDesignContract({
    extraFiles: [page],
    overrides: { [page]: '<Button class="bg-emerald-600">保存</Button>' },
  }).some((s) => s.includes("绿色系")),
  "新界面绿色按钮必须失败",
);
assert(
  checkDesignContract({
    extraFiles: [page],
    overrides: { [page]: "const style={'--app-accent':'#00FF00'};" },
  }).some((s) => s.includes("覆盖")),
  "页面私自覆盖品牌色必须失败",
);
const paper = "nsh/lib/paper/design-guard-fixture.ts";
assert.deepEqual(
  checkDesignContract({
    extraFiles: [paper],
    overrides: {
      [paper]:
        'export const html = `<article class="text-green-600">用户选择的简历主题</article>`;',
    },
  }),
  [],
  "应用规范不得锁死用户简历主题",
);
const shots = JSON.parse(source("design/baseline/v1/screenshots.json"));
shots[0].sha256 = "0".repeat(64);
assert(
  checkDesignContract({
    overrides: { "design/baseline/v1/screenshots.json": JSON.stringify(shots) },
  }).some((s) => s.includes("参考图")),
  "参考图替换不能悄悄放行",
);
console.log("PASS 设计守卫：正式基线、配色/尺度/字体漂移、局部覆盖与简历纸张边界");
