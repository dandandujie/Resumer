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
  await app.waitFor("添加模块");
  await app.press("id:editor-back");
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

test("编辑器：添加模块、填写、手动保存后重新打开仍在", async () => {
  const app = await start();
  await app.press("新建基础简历");
  await app.type("id:create-title", "编辑器回归");
  await app.press("创建");
  await app.waitFor("添加模块");
  await app.press("个人信息");
  await app.waitFor("基本信息");
  await app.type("label:姓名", "张三");
  await app.press("工作经历");
  await app.waitFor("添加条目");
  await app.press("添加条目");
  await app.waitFor("公司");
  await app.type("label:公司", "示例科技");
  await app.press("添加");
  await app.waitUntil(() => app.shows("label:亮点 1"));
  await app.type("label:亮点 1", "搭建指标体系");
  // 默认手动保存：修改后是草稿，保存后才落盘。
  await app.waitFor("未保存");
  await app.press("保存");
  await app.waitFor("已保存到本机");
  await app.press("id:editor-back");
  await app.waitFor("共 2 份简历");
  await app.type("label:搜索简历...", "编辑器回归");
  await app.press("编辑器回归");
  await app.waitFor("简历模块");
  await app.press("工作经历");
  await app.waitFor("示例科技");
  expect(app.texts()).toContain("搭建指标体系");
});

test("编辑器：撤销恢复被删除的模块，未保存时离开会询问", async () => {
  const app = await start();
  await app.type("label:搜索简历...", "编辑器回归");
  await app.press("编辑器回归");
  await app.waitFor("简历模块");
  await app.press("工作经历");
  await app.waitFor("示例科技");
  await app.press("label:删除模块：工作经历 >> nth=0");
  await app.waitUntil(() => !app.shows("示例科技"));
  await app.press("撤销");
  await app.waitFor("示例科技");
  await app.press("id:editor-back");
  await app.waitFor("有尚未保存的修改");
  await app.press("不保存");
  await app.waitFor("我的简历");
});

test("编辑器：手动保存模式下导出前要求先保存", async () => {
  const app = await start();
  await app.type("label:搜索简历...", "编辑器回归");
  await app.press("编辑器回归");
  await app.waitFor("简历模块");
  await app.press("个人信息 >> nth=0");
  await app.waitFor("基本信息");
  await app.type("label:职位", "产品经理");
  await app.press("导出");
  await app.waitFor("先保存当前工作稿");
  await app.press("id:unsaved-save");
  await app.waitFor("选择导出格式下载简历");
  expect(app.texts()).toContain("PDF");
});
