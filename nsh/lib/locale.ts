import { localeSettings } from "nsh";
import { setLocale, t } from "nsh/i18n";
import { localStorage } from "./local-storage";

/** 用户选择的界面语言保存在这个键下（沿用原有设置与备份格式）。 */
const LANGUAGE_KEY = "i18nextLng";

export type AppLocale = "zh" | "en";
/** 语言标签（zh-CN、en-US…）对应的界面语言；界面只有中、英两种，其它语言没有对应。 */
const parse = (tag: string): AppLocale | undefined => (/^zh(-|$)/.test(tag) ? "zh" : /^en(-|$)/.test(tag) ? "en" : undefined);

/**
 * 当前界面语言，以 t() 实际取到的译文为准（每份译文用 locale 键标出自己的语言）。
 * 页面里按语言内联的文案由它决定，所以不会与译文各说各话。
 */
export const appLocale = (): AppLocale => (t("locale") === "en" ? "en" : "zh");
/** 部分文案按语言内联在页面里（与原界面一致），用它取当前是否中文。 */
export const zh = () => appLocale() === "zh";

// 启动时定下界面语言：保存过的选择优先，否则取系统首选语言里第一个中文或英文，都没有就用中文（与原界面一致）。
// nsh 默认显示的已经是它时不必再设。
const initial = parse(localStorage.getItem(LANGUAGE_KEY) ?? "") ?? localeSettings().languages.map(parse).find(Boolean) ?? "zh";
if (initial !== appLocale()) setLocale(initial);

export function changeLocale(next: AppLocale) {
  localStorage.setItem(LANGUAGE_KEY, next);
  setLocale(next);
}
