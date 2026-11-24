import { effect, ErrorBoundary, type JSX, Text, View } from "nsh";
import { t } from "nsh/i18n";
import { navigate, route } from "../lib/router";
import { logError } from "../stores/error-log-store";
import { Button } from "./Button";
import { Icon } from "./Icon";

function Crashed(props: { error: unknown; reset: () => void }) {
  const message = props.error instanceof Error ? props.error.message : String(props.error);
  logError(t("common.pageCrashed"), props.error instanceof Error && props.error.stack ? `${message}\n${props.error.stack}` : message);
  // 换页即清除上一页的崩溃状态。
  const crashedAt = route();
  effect(() => {
    if (route() !== crashedAt) props.reset();
  });
  return (
    <View class="min-h-[320px] flex-1 items-center justify-center p-8">
      <View class="max-w-md items-center rounded-2xl border border-app-border bg-app-surface p-6 shadow-sm">
        <Icon name="triangleAlert" size={32} color="app-status-warning" />
        <Text class="mt-3 text-center text-base font-semibold text-app-text">{t("common.pageCrashed")}</Text>
        <Text class="mt-2 text-center text-xs leading-relaxed text-app-text-muted">{message}</Text>
        <View class="mt-5 flex-row items-center justify-center gap-2">
          <Button variant="primary" icon="rotateCcw" onPress={props.reset}>
            {t("common.retry")}
          </Button>
          <Button variant="outline" onPress={() => navigate({ name: "dashboard" })}>
            {t("common.backHome")}
          </Button>
        </View>
      </View>
    </View>
  );
}

/** 页面级错误边界：页面渲染或其中的事件处理出错时只替换该页面区域，导航和其它页面仍可用，并把错误写进错误日志。 */
export function PageBoundary(props: { children?: JSX.Element }) {
  return <ErrorBoundary fallback={(error, reset) => <Crashed error={error} reset={reset} />}>{props.children}</ErrorBoundary>;
}
