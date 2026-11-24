import { Fonts } from "resumer/native";
import type { Resume } from "../types/resume";
import { BUNDLED_FONT_FILES } from "./bundled-font-assets";
import { bytesToBase64 } from "./docx-bridge";
import { type BundledFamily, bundledFamiliesFor } from "./export-fonts";
import type { PaperFont } from "./paper/font-receiver";

/** 本机是否装有这个字体族。 */
export const fontInstalled = async (family: string) => (await Fonts.installed([family]))[0];

/**
 * 给一个纸面页按需送内置字体。返回的函数每次拿到简历就算一遍它要用哪些内置字体，
 * 把还没送过的逐个读出文件交给 deliver；同一个页面里每种字体只送一次。
 * 本机装了哪些字体在这个页面的存续期内只查一遍（每次编辑都会来问，而扫描系统字体较慢）。
 */
export function paperFontFeeder(deliver: (font: PaperFont) => void) {
  const installed = new Map<string, Promise<boolean>>();
  const available = (family: string) => {
    let known = installed.get(family);
    if (!known) installed.set(family, (known = fontInstalled(family)));
    return known;
  };
  const sent = new Set<BundledFamily>();
  const send = async (family: BundledFamily) => {
    for (const file of BUNDLED_FONT_FILES[family]) {
      const bytes = await (await fetch(file.url)).bytes();
      deliver({ family, weight: file.weight, data: bytesToBase64(bytes) });
    }
  };
  return async (resume: Pick<Resume, "themeConfig" | "sections">) => {
    for (const family of await bundledFamiliesFor(resume, available)) {
      if (sent.has(family)) continue;
      sent.add(family);
      try {
        await send(family);
      } catch (error) {
        // 没送成的下次还要再试。
        sent.delete(family);
        throw error;
      }
    }
  };
}
