import { TextView } from "nsh/base";
import { openUrl } from "nsh";

/** AI 回复里的 Markdown：正文 13px，标题与代码块按对话气泡的尺度收敛。 */
export function Markdown(props: { text: string; streaming?: boolean }) {
  return (
    <TextView
      markdown={props.text}
      options={{ streaming: props.streaming }}
      selectable
      onLinkPress={({ url }) => /^https?:/.test(url) && void openUrl(url)}
      classes={{
        root: "gap-2 text-[13px] leading-relaxed text-app-text-secondary",
        heading: "font-semibold text-app-text",
        heading1: "text-base",
        heading2: "text-[15px]",
        heading3: "text-sm",
        link: "text-app-accent underline",
        code: "rounded bg-app-hover px-1 font-mono text-xs",
        codeBlock: "rounded-lg border border-app-border bg-app-surface p-2.5 font-mono text-xs",
        blockquote: "border-l-2 border-app-border pl-3 text-app-text-muted",
        table: "rounded-lg border border-app-border",
        tableCell: "border-app-border px-2 py-1 text-xs",
        tableHeaderCell: "border-app-border bg-app-surface px-2 py-1 text-xs font-semibold",
      }}
    />
  );
}
