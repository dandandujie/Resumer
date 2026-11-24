import { expect, open, test } from "nsh/test";

const CRASHED = "页面出错了（其它页面不受影响）";

test("页面渲染出错时只替换页面区域，重试与换页都能恢复", async () => {
  const app = await open("./PageBoundary.fixture.tsx", { platform: "macos", width: 800, height: 600, locale: "zh-CN" });
  await app.waitFor("页面正常");
  await app.press("弄坏页面");
  await app.waitFor(CRASHED);
  expect(app.texts()).toContain("渲染失败示例");
  expect(app.texts()).toContain("导航仍在");
  expect(app.texts()).not.toContain("页面正常");

  // 重试：再渲染一次，仍然出错就仍然停在提示上。
  await app.press("重试");
  await app.waitFor(CRASHED);
  // 换页：清除上一页的出错状态。
  await app.press("导航仍在");
  await app.waitFor("已恢复");
  expect(app.texts()).not.toContain(CRASHED);
});
