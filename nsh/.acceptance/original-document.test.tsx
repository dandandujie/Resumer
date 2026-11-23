// 原文档（DOCX）编辑的真窗口验收：编辑器本体是 WebView 里的网页，无头运行不执行它。
// 这类简历在界面上没有新建入口，先用核心的示例程序往数据目录里放一份。在 nsh/ 下执行：
//   D="$(mktemp -d)/data"
//   cargo run --manifest-path ../crates/resumer-core/Cargo.toml --example seed_original_docx -- "$D" ../scripts/fixtures/original-document.docx
//   mkdir -p .nsh/shots && RESUMER_DATA_DIR="$D" nsh test .acceptance/original-document.test.tsx --target macos
// 各用例共用同一个数据目录、按顺序进行。
import { type App, open, test } from "nsh/test";

const OUT = ".nsh/shots";
const TITLE = "original-document";
const SAVED = "原文档编辑 · 已保存到本机";
const DIRTY = "原文档编辑 · 有未保存修改";
const start = () => open("../App.tsx", { width: 1280, height: 800, platform: "macos", locale: "zh-CN" });

async function openDocument(app: App) {
  await app.waitFor("WORKSPACE");
  await app.press(`${TITLE} >> nth=0`);
  // 编辑页要先排版、取字体。
  await app.waitFor(SAVED, { timeout: 20_000 });
  await app.wait(1000);
}

/** 点进正文并键入：WebView 不是可按的视图，用原地拖动代替点击。 */
async function typeInDocument(app: App, keys: string[]) {
  await app.drag("id:original-document", { x: 1, y: 0 });
  await app.wait(400);
  for (const key of keys) await app.keyboard.press(key);
  await app.waitFor(DIRTY);
}

test(
  "打开、编辑并手动保存",
  async () => {
    const app = await start();
    await openDocument(app);
    await app.screenshot(`${OUT}/docx-editor.png`);
    await typeInDocument(app, ["n", "s", "h"]);
    await app.screenshot(`${OUT}/docx-editor-dirty.png`);
    await app.press("id:document-save");
    await app.waitFor(SAVED);
  },
  90_000,
);

test(
  "有未保存修改时离开会询问，保存后离开",
  async () => {
    const app = await start();
    await openDocument(app);
    await typeInDocument(app, ["o", "k"]);
    await app.press("label:返回工作台");
    await app.waitFor("有尚未保存的修改");
    await app.press("id:unsaved-save");
    await app.waitFor("共 1 份简历");
  },
  90_000,
);

test(
  "历史版本里只读预览",
  async () => {
    const app = await start();
    await openDocument(app);
    await app.press("历史版本");
    await app.waitFor("当前草稿");
    await app.wait(4000);
    await app.screenshot(`${OUT}/docx-history.png`);
  },
  90_000,
);
