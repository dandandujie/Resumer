import { locale } from "nsh";
import { setLocale } from "nsh/i18n";
import { localStorage } from "./local-storage";

/** 用户选择的界面语言保存在这个键下（沿用原有设置与备份格式）。 */
const LANGUAGE_KEY = "i18nextLng";

const saved = localStorage.getItem(LANGUAGE_KEY);
if (saved) setLocale(saved.startsWith("en") ? "en" : "zh");

export type AppLocale = "zh" | "en";
export const appLocale = (): AppLocale => (locale().startsWith("en") ? "en" : "zh");
/** 部分文案按语言内联在页面里（与原界面一致），用它取当前是否中文。 */
export const zh = () => appLocale() === "zh";

export function changeLocale(next: AppLocale) {
  localStorage.setItem(LANGUAGE_KEY, next);
  setLocale(next);
}
