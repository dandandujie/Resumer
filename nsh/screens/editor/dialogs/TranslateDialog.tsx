import { effect, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import { translateResume } from "../../../lib/ai/client-ai-service";
import { navigate } from "../../../lib/router";
import { useResumeStore } from "../../../stores/resume-store";
import { Button } from "../../../ui/Button";
import { Select } from "../../../ui/Field";
import { Icon, type IconName } from "../../../ui/Icon";
import { Dialog, SECTIONED_DIALOG } from "../../../ui/Overlay";

type TranslateMode = "overwrite" | "copy";
type TranslateState = "idle" | "translating" | "success" | "error";
type Language = "zh" | "en";

/** 简历语言只有中/英两种：模板、翻译与生成提示词都只按这两种处理。 */
export const LANGUAGE_OPTIONS: { value: Language; label: string; prefix: string }[] = [
  { value: "zh", label: "中文", prefix: "🇨🇳" },
  { value: "en", label: "English", prefix: "🇺🇸" },
];
/** 翻译完成后停留多久再关闭对话框。 */
const CLOSE_DELAY_MS = 1500;
const tt = (key: string, values?: Record<string, unknown>) => t(`translate.${key}`, values);

const MODES: { value: TranslateMode; icon: IconName; label: string }[] = [
  { value: "overwrite", icon: "filePen", label: "modeOverwrite" },
  { value: "copy", icon: "filePlusCorner", label: "modeCopy" },
];

export function TranslateDialog(props: { open: boolean; resumeId: string; onClose: () => void }) {
  const target = signal<Language>("zh");
  const mode = signal<TranslateMode>("copy");
  const state = signal<TranslateState>("idle");
  const errorMessage = signal("");
  const progress = signal({ completed: 0, total: 0 });
  const failedCount = signal(0);
  // 重试同一组选择时复用请求标识：派生副本的操作保持幂等。
  let copyRequest: { key: string; id: string } | null = null;

  effect(() => {
    if (!props.open) return;
    copyRequest = null;
    state.set("idle");
    errorMessage.set("");
    progress.set({ completed: 0, total: 0 });
    failedCount.set(0);
    mode.set("copy");
    target.set((useResumeStore.getState().currentResume?.language || "en") === "zh" ? "en" : "zh");
  });

  const run = async () => {
    state.set("translating");
    errorMessage.set("");
    progress.set({ completed: 0, total: 0 });
    failedCount.set(0);
    try {
      const key = `${props.resumeId}:${target()}:${mode()}`;
      if (copyRequest?.key !== key) copyRequest = { key, id: crypto.randomUUID() };
      const result = await translateResume({
        requestId: copyRequest.id,
        resumeId: props.resumeId,
        targetLanguage: target(),
        mode: mode(),
        onProgress: (completed, total) => progress.set({ completed, total }),
      });
      failedCount.set(result.failedCount);
      state.set("success");
      setTimeout(() => {
        props.onClose();
        if (mode() === "copy" && result.newResumeId) navigate({ name: "editor", id: result.newResumeId });
      }, CLOSE_DELAY_MS);
    } catch (error) {
      state.set("error");
      errorMessage.set((error as Error)?.message || tt("error"));
    }
  };
  const percent = () => (progress().total > 0 ? Math.round((progress().completed / progress().total) * 100) : 0);

  return (
    <Dialog
      {...SECTIONED_DIALOG}
      open={props.open}
      width={448}
      icon="languages"
      title={tt("title")}
      description={tt("description")}
      closeLabel={tt("close")}
      onClose={() => state() !== "translating" && props.onClose()}
      footer={
        <If when={state() === "idle" || state() === "error"}>
          <Button variant="outline" onPress={props.onClose}>
            {tt("close")}
          </Button>
          <Button testID="translate-confirm" variant="primary" onPress={() => void run()}>
            {tt("translateAll")}
          </Button>
        </If>
      }
    >
      <View class="py-5">
        <If when={state() === "idle"}>
          <View class="gap-4">
            <View>
              <Text class="text-sm font-medium text-app-text-secondary">{tt("targetLanguage")}</Text>
              <Select label={tt("targetLanguage")} value={target()} options={LANGUAGE_OPTIONS} onChange={target.set} />
            </View>
            <View class="grid grid-cols-2 gap-2.5">
              <Each of={MODES} key={(item) => item.value}>
                {(item) => (
                  <BaseButton
                    selected={mode() === item().value}
                    onPress={() => mode.set(item().value)}
                    class="items-center gap-1.5 rounded-xl border-2 border-app-border bg-app-surface px-3 py-3 transition-colors hover:border-app-text-muted selected:border-app-accent selected:bg-app-accent-soft focus:outline-2 focus:outline-offset-[3px] focus:outline-app-accent"
                  >
                    <View class={`size-8 items-center justify-center rounded-lg ${mode() === item().value ? "bg-app-accent" : "bg-app-surface-muted"}`}>
                      <Icon name={item().icon} size={16} color={mode() === item().value ? "app-inverse" : "app-text-muted"} />
                    </View>
                    <Text class={`text-sm font-semibold ${mode() === item().value ? "text-app-accent" : "text-app-text-secondary"}`}>{tt(item().label)}</Text>
                    <Text class="text-center text-[11px] leading-tight text-app-text-muted">{tt(`${item().label}Desc`)}</Text>
                  </BaseButton>
                )}
              </Each>
            </View>
          </View>
        </If>
        <If when={state() === "translating"}>
          <View class="items-center justify-center gap-3 py-6">
            <Icon name="loaderCircle" size={32} color="app-accent" />
            <Text class="text-center text-sm font-medium text-app-text-secondary">
              {progress().total > 0 ? tt("progress", progress()) : tt("translating")}
            </Text>
            <If when={progress().total > 0}>
              <View class="h-2 w-full max-w-xs overflow-hidden rounded-full bg-app-hover">
                <View class="h-full rounded-full bg-app-accent transition-all duration-300" style={{ width: `${percent()}%` }} />
              </View>
            </If>
          </View>
        </If>
        <If when={state() === "success"}>
          <View class="items-center justify-center gap-3 py-6">
            <Icon name="circleCheck" size={32} color="app-text-secondary" />
            <Text class="text-center text-sm font-medium text-app-text-secondary">
              {failedCount() > 0 ? tt("partialSuccess", { failed: failedCount() }) : tt("success")}
            </Text>
          </View>
        </If>
        <If when={state() === "error"}>
          <View class="items-center justify-center gap-3 py-4">
            <Icon name="circleAlert" size={32} color="app-status-danger" />
            <Text class="text-center text-sm font-medium text-app-status-danger">{errorMessage() || tt("error")}</Text>
          </View>
        </If>
      </View>
    </Dialog>
  );
}
