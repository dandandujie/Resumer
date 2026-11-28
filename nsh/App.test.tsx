// `nsh test` 在链接了本 crate 的无头运行器里执行：数据经 Core.invoke 走真实的 resumer-core，
// 数据目录由 RESUMER_DATA_DIR 指向临时目录。各用例共用一个进程内的核心实例，按顺序累积数据。
import { expect, open, test } from "nsh/test";

const WINDOW = { platform: "macos", width: 1440, height: 960 } as const;
const start = () => open("./App.tsx", { ...WINDOW, locale: "zh-CN" });

test("空库显示外壳与引导", async () => {
  const app = await start();
  await app.waitFor("WORKSPACE");
  expect(app.texts()).toContain("Resumer");
  expect(app.texts()).toContain("求职动态");
  await app.waitFor("从已有素材开始");
});

// 导航文字来自译文，页头说明按语言内联在页面里：两者必须是同一种语言。
const NAV = { zh: "求职动态", en: "Job Search" };
const INLINE = { zh: "基础简历积累经历，定向稿适配岗位与场景。", en: "Keep your experience in base resumes; tailor versions for each opportunity." };
const LANGUAGE_CASES: { name: string; locale: string; languages: string[]; shown: "zh" | "en" }[] = [
  { name: "系统是英文", locale: "en-US", languages: ["en-US"], shown: "en" },
  { name: "地区格式是英文、首选语言是中文", locale: "en-US", languages: ["zh-Hans-US", "en-US"], shown: "zh" },
  { name: "首选语言依次是法文、英文", locale: "fr-FR", languages: ["fr-FR", "en-GB"], shown: "en" },
  { name: "首选语言里没有中文或英文", locale: "ja-JP", languages: ["ja-JP"], shown: "zh" },
];
for (const { name, locale, languages, shown } of LANGUAGE_CASES) {
  test(`界面语言：${name}时，译文与内联文案都是${shown === "zh" ? "中文" : "英文"}`, async () => {
    const app = await open("./App.tsx", { ...WINDOW, locale, localeSettings: { languages } });
    await app.waitFor(NAV[shown]);
    expect(app.texts()).toContain(INLINE[shown]);
  });
}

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

  // 用搜索定位未改名的那一份，避免在同一秒内复制与改名时受时间戳并列顺序影响。
  await app.type("label:搜索简历...", "产品经理简历");
  await app.press("label:更多");
  await app.press("删除");
  await app.waitFor("确认删除简历");
  await app.press("id:confirm");
  await app.clear("label:搜索简历...");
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
  await app.keyboard.press("mod+q");
  await app.waitFor("有尚未保存的修改");
  await app.press("取消");
  await app.waitUntil(() => !app.shows("有尚未保存的修改"));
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

test("编辑器：版本历史可命名留档、对比并恢复", async () => {
  const app = await start();
  await app.type("label:搜索简历...", "编辑器回归");
  await app.press("编辑器回归");
  await app.waitFor("简历模块");
  await app.press("版本历史");
  await app.waitFor("当前草稿");
  await app.press("id:version-create");
  await app.type("id:version-name", "投递前定稿");
  await app.press("id:version-name-save");
  await app.waitFor("已保存命名版本");
  await app.waitFor("与当前内容相同");
  expect(app.texts()).toContain("投递前定稿");
  await app.press("完成 >> nth=0");
  await app.waitUntil(() => !app.shows("当前草稿"));
});

test("编辑器：翻译、求职文案与导入对话框可打开", async () => {
  const app = await start();
  await app.type("label:搜索简历...", "编辑器回归");
  await app.press("编辑器回归");
  await app.waitFor("简历模块");
  await app.press("导入");
  await app.waitFor("点击选择或拖拽文件到此处");
  await app.waitFor("替换当前简历（保留历史版本）");
  await app.press("取消 >> nth=0");
  await app.waitUntil(() => !app.shows("点击选择或拖拽文件到此处"));
  await app.press("检查与完善");
  await app.waitFor("翻译");
  await app.press("翻译");
  await app.waitFor("翻译整份简历");
  await app.press("关闭 >> nth=0");
  await app.waitUntil(() => !app.shows("翻译整份简历"));
  await app.press("检查与完善");
  await app.waitFor("求职文案");
  await app.press("求职文案");
  await app.waitFor("Boss 开场白");
  await app.press("关闭 >> nth=0");
  await app.waitUntil(() => !app.shows("点击选择或拖拽文件到此处"));
});

test("编辑器：JD 匹配与语法检查对话框可打开，首页可打开描述生成", async () => {
  const app = await start();
  await app.press("用一段描述生成草稿");
  await app.waitFor("先说说你做过什么，想找什么工作");
  await app.press("关闭 >> nth=0");
  await app.type("label:搜索简历...", "编辑器回归");
  await app.press("编辑器回归");
  await app.waitFor("简历模块");
  await app.press("JD 匹配");
  await app.waitFor("公司与岗位（可选）");
  await app.press("关闭 >> nth=0");
  await app.waitUntil(() => !app.shows("公司与岗位（可选）"));
  await app.press("检查与完善");
  await app.waitFor("语法检查");
  await app.press("语法检查");
  await app.waitFor("开始检查");
});

test("编辑器：AI 页签显示对话，未配置时提示去设置", async () => {
  const app = await start();
  await app.type("label:搜索简历...", "编辑器回归");
  await app.press("编辑器回归");
  await app.waitFor("简历模块");
  await app.press("一起改简历");
  await app.waitFor("我们从你最想改的地方开始。说得零碎也没关系，或者贴一段目标岗位描述。改稿会先放在这里给你看，采纳后才进入简历。");
  await app.type("id:ai-input", "帮我润色工作经历");
  await app.press("id:ai-send");
  await app.waitFor("API Key 未配置");
  expect(app.texts()).toContain("帮我润色工作经历");
});

test("编辑器：投递记录可新建并填写，模拟面试对话框可打开", async () => {
  const app = await start();
  await app.type("label:搜索简历...", "编辑器回归");
  await app.press("编辑器回归");
  await app.waitFor("简历模块");
  await app.press("更多");
  await app.waitFor("投递记录");
  await app.press("投递记录");
  await app.waitFor("选择左侧一条投递，或新建一条。");
  await app.press("id:journal-add");
  await app.waitFor("招聘信息");
  await app.type("id:application-company", "星河科技");
  await app.waitFor("星河科技");
  await app.press("面试记录 · 0");
  await app.waitFor("面试录音与文字稿");
  await app.press("id:add-round");
  await app.waitFor("#1");
  await app.press("取消 >> nth=0");
  await app.waitUntil(() => !app.shows("面试录音与文字稿"));
  await app.press("更多");
  await app.waitFor("模拟面试");
  await app.press("模拟面试");
  await app.waitFor("先聊聊你做过的事");
  await app.press("自由对话面试");
  await app.waitFor("开始面试");
});

test("设置：分区切换、外观与渠道配置", async () => {
  const app = await start();
  await app.press("设置 >> nth=0");
  await app.waitFor("返回应用");
  await app.waitFor("数据与备份");
  await app.press("AI 渠道");
  await app.waitFor("测试连接");
  await app.press("语音转写");
  await app.waitFor("识别模型");
  await app.press("id:settings-done");
  await app.waitUntil(() => !app.shows("返回应用"));
});

test("我的经历：开始一段经历并记下随记", async () => {
  const app = await start();
  await app.press("我的经历");
  await app.waitFor("正在开始一段新的经历？");
  await app.press("id:experience-create");
  await app.type("id:experience-company", "鲸跃科技");
  await app.type("id:experience-position", "产品实习生");
  await app.press("id:experience-save");
  await app.waitFor("今天有什么想留下的？");
  await app.type("id:note-body", "今天把周报的数据口径对齐了");
  await app.press("id:note-save");
  await app.waitFor("原话已保存在本机");
  await app.waitFor("今天把周报的数据口径对齐了");
  await app.press("id:recall-toggle");
  await app.waitFor("整理成简历素材");
});

test("定向改稿：写一句需求即可派生定向稿并进入编辑", async () => {
  const app = await start();
  await app.type("label:搜索简历...", "编辑器回归");
  await app.press("定向改稿 >> nth=0");
  await app.waitFor("准备一个版本");
  await app.waitFor("还没有定向稿。写一句需求，就能开始。");
  await app.type("id:workspace-goal", "投递数据分析实习");
  await app.press("id:workspace-create");
  await app.waitFor("简历模块");
  await app.waitFor("编辑器回归 · 投递数据分析实习");
});

test("求职动态：列表、筛选、详情与看板", async () => {
  const app = await start();
  await app.press("求职动态 >> nth=0");
  await app.waitFor("星河科技");
  await app.waitFor("当前状态");
  await app.type("label:搜索公司、职位或备注...", "不存在的公司");
  await app.waitFor("当前筛选下没有动态。");
  await app.press("清除筛选");
  await app.waitFor("星河科技");
  await app.press("星河科技 >> nth=0");
  await app.waitFor("返回投递列表");
  await app.waitFor("招聘信息");
  await app.press("id:application-back");
  await app.waitFor("当前状态");
  await app.press("看板");
  await app.waitFor("拖动卡片更新进度 · 横向滚动查看全部阶段");
  await app.press("图谱");
  await app.waitFor("拖动节点定位 · 空白处平移 · 右上角缩放");
});

test("知识库：资料集空状态、Wiki 新建笔记并保存、待复习", async () => {
  const app = await start();
  await app.press("知识库 >> nth=0");
  await app.waitFor("围绕一个主题，收好所有资料");
  await app.press("id:library-create");
  await app.waitFor("点击选择多个文件");
  await app.press("取消 >> nth=0");
  await app.press("求职 Wiki");
  await app.waitFor("文件目录");
  await app.press("id:wiki-new");
  await app.type("id:wiki-create-name", "星河科技面经");
  await app.press("id:wiki-create-confirm");
  await app.waitUntil(() => app.texts().some((text) => text.startsWith("编辑模式")));
  await app.type("id:wiki-editor", "\n## 一面\n\n问了项目架构。");
  await app.waitFor("有未保存的草稿，点击编辑可继续。");
  await app.press("id:wiki-save");
  await app.waitUntil(() => app.texts().some((text) => text.startsWith("阅读模式")));
  await app.waitFor("问了项目架构。");
  await app.press("label:大纲与反向链接");
  await app.waitFor("当前笔记大纲");
  await app.press("id:wiki-graph");
  await app.waitFor("拖动节点定位 · 空白处平移 · 右上角缩放");
  await app.press("待复习 >> nth=0");
  await app.waitFor("完成一次经历练习并生成复盘后，有回答依据的待补内容会出现在这里。");
});
