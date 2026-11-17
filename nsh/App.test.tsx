// `nsh test` 在链接了本 crate 的无头运行器里执行：数据经 Core.invoke 走真实的 resumer-core。
import { expect, open, test } from "nsh/test";

test("空库启动后显示外壳与简历空状态", async () => {
  const app = await open("./App.tsx", { platform: "macos", width: 1440, height: 960, locale: "zh-CN" });
  await app.waitFor("WORKSPACE");
  expect(app.texts()).toContain("Resumer");
  expect(app.texts()).toContain("我的简历");
  await app.waitFor("从已有素材开始");
});
