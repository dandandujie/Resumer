import { openUrl } from "nsh";
import { TextView, type TextViewClasses } from "nsh/base";

/**
 * 应用内 Markdown 的唯一排版：AI 回复与 Wiki 阅读共用（原 .ai-markdown）。
 * 块间距以 8px 为基准，标题、代码块、引用与表格在此之上再加外边距。
 */
export function proseClasses(leading = "leading-[1.75]"): TextViewClasses {
  return {
    root: `gap-2 text-sm font-medium text-app-text-secondary ${leading}`,
    heading: "text-app-text",
    heading1: "mt-3 mb-1 text-[19px] font-bold",
    heading2: "mt-3 mb-1 border-b border-app-border pb-1.5 text-lg font-bold",
    heading3: "mt-2 text-base font-semibold",
    heading4: "mt-1.5 text-[15px] font-semibold text-app-text-secondary",
    list: "gap-1",
    strong: "font-bold text-app-text",
    link: "text-app-accent underline",
    code: "rounded bg-app-hover px-1.5 font-mono text-xs text-app-text",
    codeBlock: "my-1 rounded-lg border border-app-border bg-app-hover p-3.5",
    codeBlockCode: "font-mono text-[13px] leading-[1.6] text-app-text",
    blockquote: "my-1 border-l-[3px] border-app-accent pl-4 text-app-text-muted italic",
    table: "my-1 rounded-lg border border-app-border text-[13px]",
    tableCell: "border-app-border px-3 py-2",
    tableHeaderCell: "border-app-border bg-app-surface-muted px-3 py-2 font-semibold text-app-text",
    rule: "my-3 border-app-border",
  };
}

/** AI 回复里的 Markdown。 */
export function Markdown(props: { text: string; streaming?: boolean }) {
  return (
    <TextView
      markdown={props.text}
      options={{ streaming: props.streaming }}
      selectable
      onLinkPress={({ url }) => /^https?:/.test(url) && void openUrl(url)}
      classes={proseClasses()}
    />
  );
}
