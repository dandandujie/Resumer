import { openUrl } from "nsh";
import { TextView, type TextViewClasses } from "nsh/base";

/** 标题与上一块之间的距离（原 .ai-markdown：一、二级 20，三级 16），以及其中由块间距承担的部分。 */
export const PROSE_BLOCK_GAP = 8;
export const headingSpace = (level: number) => (level <= 2 ? 20 : 16);

/**
 * 应用内 Markdown 的唯一排版：AI 回复与 Wiki 阅读共用（原 .ai-markdown）。
 * 块间距以 8px 为基准，标题、代码块、引用与表格在此之上再加外边距；行高是字号的倍数，标题沿用同一倍数。
 * headingTop 为 false 时标题不带上边距：Wiki 按标题分段渲染，段间距由它自己给。
 */
export function proseClasses(leading = "leading-[1.75]", headingTop = true): TextViewClasses {
  const top = (level: number) => (headingTop ? `mt-[${headingSpace(level) - PROSE_BLOCK_GAP}px]` : "mt-0");
  return {
    root: `gap-2 text-sm font-medium text-app-text-secondary ${leading}`,
    heading: `text-app-text ${leading}`,
    heading1: `${top(1)} mb-1 text-[19px] font-bold`,
    heading2: `${top(2)} mb-1 border-b border-app-border pb-1.5 text-[18px] font-bold`,
    heading3: `${top(3)} text-[16px] font-semibold`,
    heading4: `${headingTop ? "mt-1.5" : "mt-0"} text-[15px] font-semibold text-app-text-secondary`,
    list: "gap-1 pl-[3px]",
    listMarker: "text-app-text-secondary",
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
