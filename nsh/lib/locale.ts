import { locale, localeSettings } from "nsh";
import { setLocale } from "nsh/i18n";
import { localStorage } from "./local-storage";

/** 用户选择的界面语言保存在这个键下（沿用原有设置与备份格式）。 */
const LANGUAGE_KEY = "i18nextLng";

// 界面只有中、英两种。没有保存过选择时按系统首选语言定一次，并明确设给 nsh：
// 否则 t() 取“首选语言里第一个有译文的”，而 locale() 是地区格式，两者可能指向不同语言，界面会中英混杂。
const preferred = localStorage.getItem(LANGUAGE_KEY) ?? localeSettings().languages[0] ?? "zh";
setLocale(preferred.startsWith("en") ? "en" : "zh");

export type AppLocale = "zh" | "en";
export const appLocale = (): AppLocale => (locale().startsWith("en") ? "en" : "zh");
/** 部分文案按语言内联在页面里（与原界面一致），用它取当前是否中文。 */
export const zh = () => appLocale() === "zh";

export function changeLocale(next: AppLocale) {
  localStorage.setItem(LANGUAGE_KEY, next);
  setLocale(next);
}
