// 真窗口验收走查：把每个界面状态截成一张图，供逐屏视觉验收。在 nsh/ 下执行
//   mkdir -p .nsh/shots && RESUMER_DATA_DIR="$(mktemp -d)/data" nsh test .acceptance/screens.test.tsx --target macos
// 截图写到 .nsh/shots/。各用例共用同一个数据目录、按顺序累积数据，所以要从空目录开始。
// 只有真窗口画得出界面；放在隐藏目录里，默认的无头 `nsh test` 不会收集它。
import { type App, open, test } from "nsh/test";

const OUT = ".nsh/shots";
const TIMEOUT = 150_000;
const TYPICAL = { width: 1280, height: 800 };
/** nsh.json 里窗口的最小尺寸。 */
const NARROW = { width: 1200, height: 760 };
const RESUME = "前端工程师 · 通用版";

const start = (size = TYPICAL) => open("../App.tsx", { ...size, platform: "macos", locale: "zh-CN" });

/** 等界面与动画稳定后截图。 */
async function shot(app: App, name: string, settle = 600) {
  await app.wait(settle);
  await app.screenshot(`${OUT}/${name}.png`);
}

/** 真窗口里连续输入之间要留出间隔，否则后一次输入会丢字。 */
async function fill(app: App, selector: string, text: string) {
  await app.type(selector, text);
  await app.wait(300);
}

async function openResume(app: App) {
  await app.waitFor(RESUME);
  await app.press(`${RESUME} >> nth=0`);
  await app.waitFor("简历模块");
  // 纸张预览在 WebView 里排版，留出时间。
  await app.wait(1500);
}

test(
  "首页、新建与编辑器三个页签",
  async () => {
    const app = await start();
    await app.waitFor("WORKSPACE");
    await shot(app, "dashboard-empty");

    await app.press("新建基础简历");
    await app.waitFor("从空白简历开始创建");
    await fill(app, "id:create-title", RESUME);
    await shot(app, "create-dialog");
    await app.press("创建");
    await app.waitFor("添加模块");

    await app.press("个人信息");
    await app.waitFor("基本信息");
    await fill(app, "label:姓名", "陈一鸣");
    await fill(app, "label:职位", "高级前端工程师");
    await shot(app, "editor-personal", 1500);

    await app.press("工作经历");
    await app.waitFor("添加条目");
    await app.press("添加条目");
    await app.waitFor("公司");
    await fill(app, "label:公司", "鲸跃科技");
    await app.press("添加");
    await app.waitUntil(() => app.shows("label:亮点 1"));
    await fill(app, "label:亮点 1", "主导中后台框架升级，首屏加载时间缩短 42%");
    await app.press("保存");
    await app.waitFor("已保存到本机");
    await shot(app, "editor-work", 1500);

    await app.press("排版");
    await app.waitFor("设计我的模板");
    await shot(app, "editor-style", 1200);

    await app.press("一起改简历");
    await app.waitFor("id:ai-input");
    await shot(app, "editor-ai");

    await app.press("id:editor-back");
    await app.waitFor("共 1 份简历");
    await shot(app, "dashboard");

    await app.press("用一段描述生成草稿");
    await app.waitFor("先说说你做过什么，想找什么工作");
    await shot(app, "generate-dialog");
  },
  TIMEOUT,
);

test(
  "编辑器对话框",
  async () => {
    const app = await start();
    await openResume(app);

    await app.press("导出");
    await app.waitFor("选择导出格式下载简历");
    await shot(app, "export-dialog");
    await app.press("取消 >> nth=0");
    await app.waitUntil(() => !app.shows("选择导出格式下载简历"));

    await app.press("导入");
    await app.waitFor("点击选择或拖拽文件到此处");
    await shot(app, "import-dialog");
    await app.press("取消 >> nth=0");
    await app.waitUntil(() => !app.shows("点击选择或拖拽文件到此处"));

    await app.press("版本历史");
    await app.waitFor("当前草稿");
    await app.press("id:version-create");
    await fill(app, "id:version-name", "投递前定稿");
    await app.press("id:version-name-save");
    await app.waitFor("已保存命名版本");
    await app.press("id:version-current");
    await shot(app, "version-history", 1200);
    await app.press("完成 >> nth=0");
    await app.waitUntil(() => !app.shows("当前草稿"));

    await app.press("JD 匹配");
    await app.waitFor("公司与岗位（可选）");
    await shot(app, "jd-dialog");
    await app.press("关闭 >> nth=0");
    await app.waitUntil(() => !app.shows("公司与岗位（可选）"));

    await app.press("检查与完善");
    await app.waitFor("语法检查");
    await shot(app, "editor-menu");
    await app.press("语法检查");
    await app.waitFor("开始检查");
    await shot(app, "grammar-dialog");
    await app.press("关闭 >> nth=0");
    await app.waitUntil(() => !app.shows("开始检查"));

    await app.press("检查与完善");
    await app.waitFor("翻译");
    await app.press("翻译");
    await app.waitFor("翻译整份简历");
    await shot(app, "translate-dialog");
    await app.press("关闭 >> nth=0");
    await app.waitUntil(() => !app.shows("翻译整份简历"));

    await app.press("检查与完善");
    await app.waitFor("求职文案");
    await app.press("求职文案");
    await app.waitFor("Boss 开场白");
    await shot(app, "cover-letter-dialog");
  },
  TIMEOUT,
);

test(
  "投递记录、经历练习与自由对话面试",
  async () => {
    const app = await start();
    await openResume(app);

    await app.press("更多");
    await app.waitFor("投递记录");
    await shot(app, "editor-more-menu");
    await app.press("投递记录");
    await app.waitFor("选择左侧一条投递，或新建一条。");
    await shot(app, "journal-empty");
    await app.press("id:journal-add");
    await app.waitFor("招聘信息");
    await fill(app, "id:application-company", "字节跳动");
    await fill(app, "id:application-role", "前端工程师（抖音电商）");
    await shot(app, "journal-editor");
    await app.press("面试记录 · 0");
    await app.waitFor("面试录音与文字稿");
    await app.press("id:add-round");
    await app.waitFor("#1");
    await shot(app, "journal-rounds");
    await app.press("保存 >> nth=0");
    await app.wait(800);
    await app.press("取消 >> nth=0");
    await app.waitUntil(() => !app.shows("面试录音与文字稿"));

    await app.press("更多");
    await app.waitFor("模拟面试");
    await app.press("模拟面试");
    await app.waitFor("先聊聊你做过的事");
    await shot(app, "practice-dialog");
    await app.press("自由对话面试");
    await app.waitFor("开始面试");
    await shot(app, "free-interview-dialog");
  },
  TIMEOUT,
);

test(
  "设置",
  async () => {
    const app = await start();
    await app.waitFor("WORKSPACE");
    await app.press("设置 >> nth=0");
    await app.waitFor("返回应用");
    await shot(app, "settings-general");
    await app.scroll("id:settings", 700);
    await shot(app, "settings-general-lower");
    await app.press("AI 渠道");
    await app.waitFor("测试连接");
    await shot(app, "settings-ai");
    await app.press("语音转写");
    await app.waitFor("识别模型");
    await shot(app, "settings-speech");
  },
  TIMEOUT,
);

test(
  "我的经历、随记与桌面提醒",
  async () => {
    const app = await start();
    await app.waitFor("WORKSPACE");
    await app.press("我的经历");
    await app.waitFor("正在开始一段新的经历？");
    await shot(app, "notes-empty");
    await app.press("id:experience-create");
    await fill(app, "id:experience-company", "鲸跃科技");
    await fill(app, "id:experience-position", "高级前端工程师");
    await shot(app, "notes-experience-form");
    await app.press("id:experience-save");
    await app.waitFor("今天有什么想留下的？");
    await fill(app, "id:note-body", "今天把周报的数据口径对齐了，顺手补了埋点文档。");
    await app.press("id:note-save");
    await app.waitFor("原话已保存在本机");
    await shot(app, "notes");
    await app.press("id:recall-toggle");
    await app.waitFor("整理成简历素材");
    await shot(app, "notes-recall");
    await app.press("id:reminder-settings");
    await app.waitFor("定时提醒");
    await shot(app, "reminder-settings");
  },
  TIMEOUT,
);

test(
  "定向改稿空间",
  async () => {
    const app = await start();
    await app.waitFor(RESUME);
    await app.press("我的经历");
    await app.waitFor("进行中 · 1 个片段");
    await shot(app, "notes-list");
    await app.press("我的简历 >> nth=0");
    await app.waitFor(RESUME);
    await app.press("定向改稿 >> nth=0");
    await app.waitFor("准备一个版本");
    await shot(app, "workspace-empty");
    await fill(app, "id:workspace-goal", "投递字节跳动电商前端");
    await shot(app, "workspace-goal");
    await app.press("id:workspace-create");
    await app.waitFor("简历模块");
    await shot(app, "editor-targeted", 1800);
    await app.press("id:editor-back");
    await app.waitFor("WORKSPACE");
    await shot(app, "workspace-with-target");
  },
  TIMEOUT,
);

test(
  "求职动态：列表、详情、看板与图谱",
  async () => {
    const app = await start();
    await app.waitFor("WORKSPACE");
    await app.press("求职动态 >> nth=0");
    await app.waitFor("字节跳动");
    await shot(app, "insights-list");
    await app.press("字节跳动 >> nth=0");
    await app.waitFor("返回投递列表");
    await shot(app, "insights-detail");
    await app.press("id:application-back");
    await app.waitFor("当前状态");
    await app.press("看板");
    await app.waitFor("拖动卡片更新进度 · 横向滚动查看全部阶段");
    await shot(app, "insights-kanban");
    await app.press("图谱");
    await app.waitFor("拖动节点定位 · 空白处平移 · 右上角缩放");
    await shot(app, "insights-graph", 2500);
  },
  TIMEOUT,
);

test(
  "知识库：资料集、Wiki 与待复习",
  async () => {
    const app = await start();
    await app.waitFor("WORKSPACE");
    await app.press("知识库 >> nth=0");
    await app.waitFor("围绕一个主题，收好所有资料");
    await shot(app, "library-empty");
    await app.press("id:library-create");
    await app.waitFor("点击选择多个文件");
    await shot(app, "library-create-dialog");
    await app.press("取消 >> nth=0");

    await app.press("求职 Wiki");
    await app.waitFor("文件目录");
    await shot(app, "wiki-welcome", 1000);
    await app.press("id:wiki-new");
    await fill(app, "id:wiki-create-name", "字节跳动面经");
    await shot(app, "wiki-create-dialog");
    await app.press("id:wiki-create-confirm");
    await app.waitUntil(() => app.texts().some((text) => text.startsWith("编辑模式")));
    await fill(app, "id:wiki-editor", "\n## 一面\n\n- 技术基础与手写代码\n- 问了中后台框架升级的取舍\n\n## 二面\n\n系统设计，重点是性能与可观测性。");
    await shot(app, "wiki-edit");
    await app.press("id:wiki-save");
    await app.waitUntil(() => app.texts().some((text) => text.startsWith("阅读模式")));
    await shot(app, "wiki-read", 1000);
    await app.press("label:大纲与反向链接");
    await app.waitFor("当前笔记大纲");
    await shot(app, "wiki-outline");
    await app.press("label:大纲与反向链接");
    await app.waitUntil(() => !app.shows("当前笔记大纲"));
    await app.press("id:wiki-graph");
    await app.waitFor("拖动节点定位 · 空白处平移 · 右上角缩放");
    await shot(app, "wiki-graph", 2500);
    await app.press("待复习 >> nth=0");
    await app.waitFor("完成一次经历练习并生成复盘后，有回答依据的待补内容会出现在这里。");
    await shot(app, "reviews-empty");
  },
  TIMEOUT,
);

test(
  "深色外观",
  async () => {
    const app = await start();
    await app.waitFor("WORKSPACE");
    await app.press("设置 >> nth=0");
    await app.waitFor("返回应用");
    await app.press("id:appearance-dark");
    await shot(app, "dark-settings", 1000);
    await app.press("id:settings-done");
    await app.waitUntil(() => !app.shows("返回应用"));
    await shot(app, "dark-dashboard");
    await openResume(app);
    await app.press("工作经历 >> nth=0");
    await app.waitFor("添加条目");
    await shot(app, "dark-editor", 800);
    await app.press("id:editor-back");
    await app.waitFor("WORKSPACE");
    await app.press("求职动态 >> nth=0");
    await app.waitFor("当前状态");
    await shot(app, "dark-insights");
    await app.press("知识库 >> nth=0");
    await app.press("求职 Wiki");
    await app.waitFor("文件目录");
    await app.press("字节跳动面经 >> nth=0");
    await app.waitUntil(() => app.texts().some((text) => text.startsWith("阅读模式")));
    await shot(app, "dark-wiki", 1000);
    await app.press("我的简历 >> nth=0");
    await app.waitFor(RESUME);
    await app.press("我的经历");
    await app.waitFor("进行中 · 1 个片段");
    await app.press("鲸跃科技 >> nth=0");
    await app.waitFor("今天有什么想留下的？");
    await shot(app, "dark-notes");
    // 恢复浅色，后面的用例与下次运行都从浅色开始。
    await app.press("设置 >> nth=0");
    await app.waitFor("返回应用");
    await app.press("id:appearance-light");
    await app.wait(600);
  },
  TIMEOUT,
);

test(
  "最小窗口尺寸",
  async () => {
    const app = await start(NARROW);
    await app.waitFor("WORKSPACE");
    await shot(app, "narrow-dashboard");
    await openResume(app);
    await app.press("工作经历 >> nth=0");
    await app.waitFor("添加条目");
    await shot(app, "narrow-editor", 800);
    await app.press("id:editor-back");
    await app.waitFor("WORKSPACE");
    await app.press("求职动态 >> nth=0");
    await app.waitFor("当前状态");
    await shot(app, "narrow-insights");
    await app.press("知识库 >> nth=0");
    await app.press("求职 Wiki");
    await app.waitFor("文件目录");
    await shot(app, "narrow-wiki", 1000);
    await app.press("设置 >> nth=0");
    await app.waitFor("返回应用");
    await shot(app, "narrow-settings");
  },
  TIMEOUT,
);

test(
  "随手记桌面小窗",
  async () => {
    const app = await start();
    await app.waitFor(RESUME);
    await app.press("我的经历");
    await app.waitFor("进行中 · 1 个片段");
    await app.press("鲸跃科技 >> nth=0");
    await app.waitFor("今天有什么想留下的？");
    await app.press("id:reminder-settings");
    await app.waitFor("定时提醒");
    await app.press("试一下");
    await app.wait(1500);
    await app.window("desktop-note").screenshot(`${OUT}/desktop-note.png`);
  },
  60_000,
);
