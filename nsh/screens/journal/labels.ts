import { appLocale } from "../../lib/locale";
import type { ApplicationStatus, InterviewFormat, OutcomeResult } from "../../stores/journal-store";
import type { ColorToken } from "../../ui/Icon";

/** 状态 / 形式 / 结果 到 journal 命名空间文案 key 的映射，几个页面共用。 */
export const STATUS_KEY: Record<ApplicationStatus, string> = {
  submitted: "statusSubmitted",
  screening: "statusScreening",
  interview: "statusInterview",
  offer: "statusOffer",
  rejected: "statusRejected",
  declined: "statusDeclined",
  ghosted: "statusGhosted",
};
export const FORMAT_KEY: Record<InterviewFormat, string> = {
  phone: "formatPhone",
  video: "formatVideo",
  onsite: "formatOnsite",
  "take-home": "formatTakeHome",
  other: "formatOther",
};
export const OUTCOME_KEY: Record<OutcomeResult, string> = {
  offer: "outcomeOffer",
  rejected: "outcomeRejected",
  withdrew: "outcomeWithdrew",
  ghosted: "outcomeGhosted",
};

const STATUS_TONE: Record<ApplicationStatus, ColorToken> = {
  submitted: "app-text-secondary",
  screening: "app-status-warning",
  interview: "app-status-warning",
  offer: "app-status-success",
  rejected: "app-text-muted",
  declined: "app-text-muted",
  ghosted: "app-text-muted",
};
export const statusTone = (status: ApplicationStatus) => STATUS_TONE[status];

const SHORT_DATE_TIME = { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" } as const;
const dateLocale = () => (appLocale() === "en" ? "en-US" : "zh-CN");

export function formatDateTime(value: string | undefined): string {
  if (!value) return "";
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toLocaleString(dateLocale(), SHORT_DATE_TIME) : value;
}
export const formatUnixSeconds = (seconds: number) => new Date(seconds * 1000).toLocaleString(dateLocale(), SHORT_DATE_TIME);
