import { appInfo, Clipboard, Overlay, platform, Scroll, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import { classifyAiError, formatDiagnostics, hostOf } from "../lib/ai-error";
import { getAIConfig } from "../lib/api";
import { type ErrorLogEntry, useErrorLogStore } from "../stores/error-log-store";
import { Button } from "./Button";
import { Icon } from "./Icon";
import { toast } from "./Toast";

function formatTime(ts: number) {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** 诊断信息：版本、平台、当前渠道（只带主机名，不带 Key）与原始错误，一键复制给开发者或服务商。 */
function diagnosticsFor(entry: ErrorLogEntry): string {
  const config = getAIConfig();
  return formatDiagnostics({
    time: new Date(entry.time).toISOString(),
    appVersion: appInfo().version ?? "",
    platform: platform.os,
    provider: config.provider,
    baseUrlHost: hostOf(config.baseUrl),
    model: config.model,
    webSearchMode: config.webSearchMode || "off",
    error: [entry.title, entry.detail].filter(Boolean).join(": "),
  });
}

/** 左下角可逐条关闭的错误日志；没有错误时不显示。整个应用放一个。 */
export function ErrorLog() {
  const errors = () => useErrorLogStore().errors;
  const { dismiss, clear } = useErrorLogStore.getState();
  const collapsed = signal(false);
  const copy = async (entry: ErrorLogEntry) => {
    await Clipboard.writeText(diagnosticsFor(entry));
    toast.success(t("common.diagnosticsCopied"));
  };
  const hint = (entry: ErrorLogEntry) => {
    const kind = classifyAiError(`${entry.title} ${entry.detail || ""}`);
    return kind === "unknown" ? "" : t(`errors.hint.${kind}`);
  };
  return (
    <If when={errors().length > 0}>
      <Overlay style={{ pointerEvents: "box-none", left: 0, bottom: 0, padding: 12 }}>
        <View testID="error-log" class="w-80 max-w-full overflow-hidden rounded-xl border border-app-border bg-app-surface shadow-2xl">
          <View class="flex-row items-center gap-2 border-b border-app-border px-3 py-2">
            <Icon name="octagonAlert" size={14} color="app-status-danger" />
            <Text class="flex-1 text-xs font-semibold text-app-text">{`${t("common.errorLogTitle")} · ${errors().length}`}</Text>
            <Button
              variant="ghost"
              size="icon-xs"
              icon={collapsed() ? "chevronUp" : "chevronDown"}
              label={collapsed() ? t("common.expand") : t("common.collapse")}
              onPress={() => collapsed.update((value) => !value)}
            />
            <Button variant="ghost" size="icon-xs" icon="trash2" label={t("common.clearAll")} onPress={clear} />
          </View>
          <If when={!collapsed()}>
            <Scroll class="max-h-64">
              <Each of={errors()} key={(entry) => entry.id}>
                {(entry, index) => (
                  <View class="flex-row gap-2 border-app-border px-3 py-2" classList={{ "border-t": index() > 0 }}>
                    <View class="min-w-0 flex-1">
                      <View class="flex-row items-baseline gap-2">
                        <Text class="min-w-0 flex-1 text-xs font-medium text-app-text">{entry().title}</Text>
                        <Text class="shrink-0 text-[10px] text-app-text-muted tabular-nums">{formatTime(entry().time)}</Text>
                      </View>
                      <If when={entry().detail}>
                        <Text class="mt-0.5 text-[11px] leading-snug text-app-text-muted">{entry().detail}</Text>
                      </If>
                      <If when={hint(entry())}>
                        <View class="mt-1 rounded bg-app-accent-soft/25 px-1.5 py-1">
                          <Text class="text-[11px] leading-snug text-app-text">{hint(entry())}</Text>
                        </View>
                      </If>
                      <BaseButton onPress={() => void copy(entry())} class="mt-1 flex-row items-center gap-1 self-start">
                        <Icon name="clipboardCopy" size={12} color="app-text-muted" />
                        <Text class="text-[10px] text-app-text-muted">{t("common.copyDiagnostics")}</Text>
                      </BaseButton>
                    </View>
                    <Button variant="ghost" size="icon-xs" icon="x" label={t("common.close")} class="size-5" onPress={() => dismiss(entry().id)} />
                  </View>
                )}
              </Each>
            </Scroll>
          </If>
        </View>
      </Overlay>
    </If>
  );
}
