// 随应用分发的内置中文字体（思源黑体、思源宋体、霞鹜文楷）。在这里导入了，打包时才会带上：
// 纸面所在的网页用到时，界面读出字体文件送过去（lib/paper-fonts.ts）；
// 导出时核心按文件路径直接读同一批文件（宿主在 nsh/src/lib.rs 的 fonts_dir 里给出目录）。
import kai from "../assets/export-fonts/LXGWWenKai-Regular.woff2?url";
import heiBold from "../assets/export-fonts/NotoSansSC-Bold.woff2?url";
import hei from "../assets/export-fonts/NotoSansSC-Regular.woff2?url";
import songBold from "../assets/export-fonts/NotoSerifSC-Bold.woff2?url";
import song from "../assets/export-fonts/NotoSerifSC-Regular.woff2?url";
import officeFonts from "../assets/export-fonts/office-fonts.zip?url";
import type { BundledFamily } from "./export-fonts";

/** 各内置字体族的字重与文件。 */
export const BUNDLED_FONT_FILES: Record<BundledFamily, { weight: number; url: string }[]> = {
  "Reseumer Hei": [
    { weight: 400, url: hei },
    { weight: 700, url: heiBold },
  ],
  "Reseumer Song": [
    { weight: 400, url: song },
    { weight: 700, url: songBold },
  ],
  "Reseumer Kai": [{ weight: 400, url: kai }],
};

/** 供 Word 嵌入的整套 TTF（由 scripts/build-office-fonts.py 从上面的 woff2 生成）。界面不读它，导入只为让它随应用分发。 */
export const OFFICE_FONTS_ARCHIVE = officeFonts;
