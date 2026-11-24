import type { ScrollbarTheme } from "nsh/base";

// 应用工作区的低对比滚动条（原 globals.css 的 ::-webkit-scrollbar 规则）：8 宽的轨道里一条 4 宽的圆角滑块，指针移上去加深。
// nsh 的滚动条浮在内容上，不占宽度：内容溢出时，这里的内容区比原界面宽 8px。

const LOOK = {
  vertical: { class: "absolute inset-y-0 right-0 w-2 p-0.5", thumbClass: "w-full rounded-full bg-app-border hover:bg-app-text-muted" },
  horizontal: { class: "absolute inset-x-0 bottom-0 h-2 p-0.5", thumbClass: "h-full rounded-full bg-app-border hover:bg-app-text-muted" },
};

/**
 * 全应用的默认：滚动时出现，停下两秒后隐去。
 * 不能把“常显”设成默认：按内容定高的滚动区（对话框里的表单、多行输入）内容与视口只差不到一个像素，
 * 此版 nsh 会把它当成溢出，常显时就会凭空画出一条与轨道等长的滑块。
 */
export const APP_SCROLLBARS: ScrollbarTheme = { mode: "scrolling", motion: { exit: 160 }, ...LOOK };

/** 页面与栏目的主滚动区（占满所在区域、内容自上而下排）：内容超出时滚动条常显，与原界面一致。 */
export const PAGE_SCROLLBAR: ScrollbarTheme = { mode: "always", ...LOOK };

/** 编辑器的模块列表与表单区（原界面用的是另一种滚动区）：滚动或指针移到右缘时才出现，轨道 10 宽、滑块 7 宽。 */
export const PANE_SCROLLBAR: ScrollbarTheme = {
  mode: "hover",
  vertical: { class: "absolute inset-y-0 right-0 w-2.5 border-l border-transparent p-px", thumbClass: "w-full rounded-full bg-app-border" },
};

/** 不给外观的方向保留平台自己的指示条（悬浮、不常显）：Wiki 页签条在原界面里就是系统的细滚动条。 */
export const PLATFORM_SCROLLBAR: ScrollbarTheme = {};
