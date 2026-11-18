// `nsh test` 在链接了本 crate 的无头运行器里执行：数据经 Core.invoke 走真实的 resumer-core，
// 数据目录由 RESUMER_DATA_DIR 指向临时目录。各用例共用一个进程内的核心实例，按顺序累积数据。
import { expect, open, test } from "nsh/test";

const start = () => open("./App.tsx", { platform: "macos", width: 1440, height: 960, locale: "zh-CN" });

test("空库显示外壳与引导", async () => {
  const app = await start();
  await app.waitFor("WORKSPACE");
  expect(app.texts()).toContain("Resumer");
  expect(app.texts()).toContain("求职动态");
  await app.waitFor("从已有素材开始");
});

test("新建简历后进入编辑器，返回首页可见", async () => {
  const app = await start();
  await app.press("新建基础简历");
  await app.waitFor("从空白简历开始创建");
  await app.type("id:create-title", "产品经理简历");
  await app.press("创建");
  await app.waitUntil(() => !app.shows("从空白简历开始创建"));
  await app.press("我的简历");
  await app.waitFor("产品经理简历");
  await app.waitFor("共 1 份简历");
  await app.waitFor("基础简历 · 0 份定向稿");
});

test("搜索、复制、重命名与删除", async () => {
  const app = await start();
  await app.waitFor("产品经理简历");
  await app.type("label:搜索简历...", "不存在");
  await app.waitFor("没有找到匹配的简历");
  await app.clear("label:搜索简历...");
  await app.waitFor("产品经理简历");

  await app.press("label:更多");
  await app.press("复制");
  await app.waitFor("共 2 份简历");

  await app.press("label:更多 >> nth=1");
  await app.press("重命名");
  // 无头运行器的 type 只追加文字、不体现选区；全选替换需在真窗口验证。
  await app.clear("label:重命名");
  await app.type("label:重命名", "产品经理（数据方向）");
  await app.submit("label:重命名");
  await app.waitFor("产品经理（数据方向）");

  // 刚改名的那份按最近编辑排到了第一行，副本在第二行。
  await app.press("label:更多 >> nth=1");
  await app.press("删除");
  await app.waitFor("确认删除简历");
  await app.press("id:confirm");
  await app.waitFor("共 1 份简历");
  expect(app.texts()).toContain("产品经理（数据方向）");
  expect(app.texts()).not.toContain("产品经理简历 (Copy)");
});
