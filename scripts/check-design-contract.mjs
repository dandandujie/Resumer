// 设计语义守卫；不锁定源文件哈希或把每次功能变更当作重新设计。
// 界面在 nsh/ 下：语义色与圆角等变量在 nsh/theme.json，共享控件在 nsh/ui/，页面在 nsh/screens/。
import { readFileSync, readdirSync, statSync } from "node:fs";
import { resolve, extname, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
export const projectRoot = resolve(
  fileURLToPath(new URL("..", import.meta.url)),
);
const THEME = "nsh/theme.json";
const APP = "nsh/App.tsx";
const BUTTON = "nsh/ui/Button.tsx";
/** 只有共享控件目录可以直接使用 nsh 的基础选择器。 */
const SHARED_CONTROLS = "nsh/ui/";
const canonical = (s) => s.replace(/'/g, '"').replace(/\s+/g, "").toLowerCase();
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");
function filesUnder(root, path) {
  if (statSync(resolve(root, path)).isFile()) return [path];
  const out = [];
  for (const entry of readdirSync(resolve(root, path), {
    withFileTypes: true,
  })) {
    const child = `${path}/${entry.name}`;
    if (entry.isDirectory()) out.push(...filesUnder(root, child));
    else if ([".ts", ".tsx", ".css"].includes(extname(child))) out.push(child);
  }
  return out;
}
/**
 * @param {{ root?: string, overrides?: Record<string, string>, extraFiles?: string[] }} [options]
 *   overrides 以给定内容代替磁盘上的文件，extraFiles 追加要扫描的文件（供自测构造漂移）。
 * @returns {string[]} 违反设计契约之处；空数组表示通过。
 */
export function checkDesignContract({
  root = projectRoot,
  overrides = {},
  extraFiles = [],
} = {}) {
  const read = (path) =>
    overrides[path] ?? readFileSync(resolve(root, path), "utf8");
  const current = JSON.parse(read("design/baseline/current.json"));
  const contract = JSON.parse(read(current.contract));
  const issues = [];
  const require = (condition, message) => {
    if (!condition) issues.push(message);
  };
  const theme = JSON.parse(read(THEME)).cssVars;
  // 契约里的色名带 -- 前缀（CSS 变量的写法），主题文件里不带。
  for (const [mode, expected] of Object.entries(contract.palette))
    for (const [name, value] of Object.entries(expected))
      require(canonical(theme[mode][name.replace(/^--/, "")] || "") ===
        canonical(value), `${mode} ${name} 偏离已确认颜色 ${value}`);
  for (const entry of contract.scaleRules) {
    const text = read(entry.file);
    if (entry.token)
      require(canonical(JSON.parse(text).cssVars.theme[entry.token] || "") ===
        canonical(entry.value), `${entry.rule}：${entry.file} 的 ${entry.token} 偏离设计基线 ${entry.value}`);
    if (entry.contains)
      require(text.includes(
        entry.contains,
      ), `${entry.rule}：${entry.file} 应包含 ${entry.contains}`);
    if (entry.absent)
      require(!text.includes(
        entry.absent,
      ), `${entry.rule}：${entry.file} 不应出现 ${entry.absent}`);
  }
  const app = read(APP);
  // 英文界面用 Sora，中文界面用系统字体：字体文件由 App 导入（导入了才随应用分发），只在非中文时套用。
  require(/import\s+Sora\s+from\s+"\.\/assets\/fonts\/sora-[\w-]+\.woff2"/.test(
    app,
  ), "缺少共享 Sora 字体入口");
  require(/zh\(\)\s*\?\s*""\s*:\s*`font-\[\$\{Sora\}\]`/.test(
    app,
  ), "应用字体应继续使用 Sora 与中文系统字体回退");
  const button = read(BUTTON);
  for (const name of contract.buttonVariants)
    require(new RegExp(`\\b${name}\\s*:`).test(
      button,
    ), `缺少共享按钮变体 ${name}`);
  require(button.includes("VARIANTS") &&
    button.includes("variant().box"), "共享按钮必须保留状态样式入口");
  for (const state of ["hover:", "active:", "disabled:", "focus:"])
    require(button.includes(state), `共享控件缺少 ${state} 状态`);
  const files = new Set([
    ...contract.scanDirectories.flatMap((path) => filesUnder(root, path)),
    ...extraFiles,
  ]);
  for (const file of files) {
    if (
      contract.contentAppearanceExceptions.some(
        (e) =>
          file === e.path ||
          file.startsWith(e.path.endsWith("/") ? e.path : e.path + "/"),
      )
    )
      continue;
    const text = read(file);
    if (file.endsWith(".tsx") && !file.startsWith(SHARED_CONTROLS))
      require(!/import\s*\{[^}]*\bSelect\b[^}]*\}\s*from\s*["']nsh\/base["']/.test(
        text,
      ), `${file} 直接使用基础选择器，请复用共享 Select`);
    require(!/(?:bg|text|border|ring|outline|from|via|to)-(?:green|emerald|lime|teal)-\d{2,3}\b/.test(
      text,
    ), `${file} 引入应用绿色系工具类，请使用共享语义色`);
    require(!/["']?--app-[\w-]+["']?\s*:/.test(
      stripComments(text),
    ), `${file} 覆盖了全局 --app-* 语义色，请在共享样式中维护`);
  }
  const screenshots = JSON.parse(read("design/baseline/v1/screenshots.json"));
  for (const shot of screenshots) {
    if (basename(shot.path) !== shot.path || !shot.path.endsWith(".png")) {
      issues.push("参考图路径无效");
      continue;
    }
    try {
      const bytes = readFileSync(
        resolve(root, "design/baseline/v1", shot.path),
      );
      require(createHash("sha256").update(bytes).digest("hex") ===
        shot.sha256, `参考图 ${shot.path} 已改变，请保留已确认的原始参考`);
    } catch {
      issues.push(`缺少参考图 ${shot.path}`);
    }
  }
  require(contract.status === "approved" &&
    contract.version === "2.0" && current.version === contract.version, "设计基线必须保留明确的已确认版本");
  require(read("AGENTS.md").includes("DESIGN.md") &&
    read("AGENTS.md").includes(
      "check:design",
    ), "项目指令必须接入设计规范与检查入口");
  require(read("DESIGN.md").includes("已获用户确认") &&
    !read("DESIGN.md").includes(
      "状态：**待用户体验确认**",
    ), "设计文档尚未升级为已确认规范");
  return issues;
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const issues = checkDesignContract();
  if (issues.length) {
    for (const issue of issues) console.error("FAIL " + issue);
    process.exitCode = 1;
  } else
    console.log(
      "PASS Resumer 设计基线 v2.0：颜色、尺度、字体、控件状态与页面语义色",
    );
}
