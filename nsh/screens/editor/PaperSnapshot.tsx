import { token, WebView, type WebViewRef } from "nsh";
import { zh } from "../../lib/locale";
import type { PaperFont } from "../../lib/paper/font-receiver";
import { previewHtml } from "../../lib/paper/render";
import { paperFontFeeder } from "../../lib/paper-fonts";
import { logError } from "../../stores/error-log-store";
import type { Resume } from "../../types/resume";

/** 只读的纸面（历史版本的预览）：一张静态网页，纸面要用的内置字体在页面就绪后逐份送入。 */
export function PaperSnapshot(props: { resume: Resume; testID?: string }) {
  let view: WebViewRef | undefined;
  // 连续发送会丢消息：一次只送一份，等页面回报后再送下一份。
  const waiting: PaperFont[] = [];
  let sending = false;
  const next = () => {
    const font = sending ? undefined : waiting.shift();
    if (!font) return;
    sending = true;
    view?.postMessage(JSON.stringify(font));
  };
  const failed = (reason: unknown) => logError(zh() ? "简历字体加载失败" : "Resume font failed to load", String((reason as Error)?.message || reason));
  const feed = paperFontFeeder((font) => {
    waiting.push(font);
    next();
  });
  const onMessage = (event: { type: "ready" } | { type: "font"; family: string; error: string | null }) => {
    if (event.type === "ready") return void feed(props.resume).catch(failed);
    if (event.error) failed(`${event.family}: ${event.error}`);
    sending = false;
    next();
  };
  return (
    <WebView
      ref={view}
      testID={props.testID}
      class="min-h-0 flex-1"
      html={previewHtml(props.resume, token("app-surface-muted"))}
      onMessage={({ data }) => onMessage(JSON.parse(data))}
    />
  );
}
