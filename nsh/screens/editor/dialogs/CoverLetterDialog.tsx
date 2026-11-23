import { Clipboard, effect, Scroll, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import * as api from "../../../lib/api";
import type { CoverLetterStyle } from "../../../lib/api";
import { useEditorStore } from "../../../stores/editor-store";
import { logError } from "../../../stores/error-log-store";
import { useJournalStore } from "../../../stores/journal-store";
import { useResumeStore } from "../../../stores/resume-store";
import { Button } from "../../../ui/Button";
import { Disclosure } from "../../../ui/Controls";
import { Input, Textarea } from "../../../ui/Field";
import { Icon, type IconName } from "../../../ui/Icon";
import { Dialog, SECTIONED_DIALOG } from "../../../ui/Overlay";
import { toast } from "../../../ui/Toast";
import { ApplicationContextPicker } from "./ApplicationContextPicker";

const STYLES: { value: CoverLetterStyle; icon: IconName; label: string }[] = [
  { value: "boss_greeting", icon: "messageSquareText", label: "styleBoss" },
  { value: "email", icon: "mail", label: "styleEmail" },
  { value: "self_intro", icon: "mic", label: "styleIntro" },
];
const ERROR_LIMIT = 200;
const tc = (key: string) => t(`coverLetter.${key}`);

export function CoverLetterDialog(props: { open: boolean; resumeId: string; onClose: () => void }) {
  const style = signal<CoverLetterStyle>("boss_greeting");
  const jobDescription = signal("");
  const company = signal("");
  const role = signal("");
  const sourceApplicationId = signal<string | null>(null);
  const generating = signal(false);
  const result = signal("");
  const error = signal("");
  const targetOpen = signal(false);

  effect(() => {
    if (!props.open) return;
    void useJournalStore.getState().hydrate();
    // 从投递记录发起时把岗位上下文带进来，打开时一次性消费。
    const prefill = useEditorStore.getState().toolPrefill;
    if (!prefill) return;
    jobDescription.set(prefill.jd || "");
    company.set(prefill.company || "");
    role.set(prefill.role || "");
    sourceApplicationId.set(prefill.applicationId || null);
    targetOpen.set(!!prefill.company || !!prefill.role);
    result.set("");
    useEditorStore.getState().setToolPrefill(null);
  });

  const generate = async () => {
    if (generating()) return;
    generating.set(true);
    error.set("");
    try {
      result.set(
        await api.aiCoverLetter({
          resumeId: props.resumeId,
          jobDescription: jobDescription().trim() || undefined,
          company: company().trim() || undefined,
          role: role().trim() || undefined,
          style: style(),
          language: useResumeStore.getState().currentResume?.language || "zh",
        }),
      );
    } catch (caught) {
      error.set(String((caught as Error)?.message || caught).slice(0, ERROR_LIMIT) || tc("error"));
    } finally {
      generating.set(false);
    }
  };
  const copy = () =>
    Clipboard.writeText(result()).then(
      () => toast.success(tc("copied")),
      () => logError(tc("copyFailed")),
    );
  const close = () => {
    if (generating()) return;
    props.onClose();
    result.set("");
    company.set("");
    role.set("");
    sourceApplicationId.set(null);
    error.set("");
  };

  return (
    <Dialog
      {...SECTIONED_DIALOG}
      open={props.open}
      width={672}
      icon="penLine"
      title={tc("title")}
      description={tc("description")}
      closeLabel={tc("close")}
      onClose={close}
      footer={
        <>
          <Button variant="outline" disabled={generating()} onPress={close}>
            {tc("close")}
          </Button>
          <If
            when={result()}
            else={
              <Button testID="cover-generate" variant="primary" icon={generating() ? "loaderCircle" : undefined} disabled={generating()} onPress={() => void generate()}>
                {generating() ? tc("generating") : tc("generate")}
              </Button>
            }
          >
            <Button variant="outline" icon={generating() ? "loaderCircle" : "rotateCcw"} disabled={generating()} onPress={() => void generate()}>
              {tc("regenerate")}
            </Button>
            <Button variant="primary" icon="copy" onPress={() => void copy()}>
              {tc("copy")}
            </Button>
          </If>
        </>
      }
    >
      <Scroll class="my-4 min-h-0 shrink">
        <If
          when={result()}
          else={
            <View class="gap-4">
              <View class="grid grid-cols-3 gap-3">
                <Each of={STYLES} key={(item) => item.value}>
                  {(item) => (
                    <BaseButton
                      selected={style() === item().value}
                      onPress={() => style.set(item().value)}
                      class="items-center gap-1.5 rounded-lg border-2 border-app-border bg-app-surface p-4 transition-colors hover:border-app-text-muted selected:border-app-accent selected:bg-app-accent-soft focus:outline-2 focus:outline-offset-[3px] focus:outline-app-accent"
                    >
                      <Icon name={item().icon} size={20} color={style() === item().value ? "app-accent" : "app-text-muted"} />
                      <Text class={`text-sm font-medium ${style() === item().value ? "text-app-accent" : "text-app-text-secondary"}`}>{tc(item().label)}</Text>
                      <Text class="text-center text-[11px] leading-snug text-app-text-muted">{tc(`${item().label}Desc`)}</Text>
                    </BaseButton>
                  )}
                </Each>
              </View>
              <ApplicationContextPicker
                resumeId={props.resumeId}
                value={sourceApplicationId()}
                onChoose={(application) => {
                  sourceApplicationId.set(application.id);
                  company.set(application.company);
                  role.set(application.role);
                  jobDescription.set(application.jd);
                }}
              />
              <Disclosure contentClass="" title="公司与岗位（可选）" open={targetOpen() || !!company() || !!role()} onToggle={() => targetOpen.update((open) => !open)}>
                <View class="grid grid-cols-2 gap-2">
                  <View class="gap-0.5">
                    <Text class="text-xs text-app-text-muted">{tc("company")}</Text>
                    <Input label={tc("company")} value={company()} onChange={company.set} />
                  </View>
                  <View class="gap-0.5">
                    <Text class="text-xs text-app-text-muted">{tc("role")}</Text>
                    <Input label={tc("role")} value={role()} onChange={role.set} />
                  </View>
                </View>
              </Disclosure>
              <View>
                <Text class="text-sm font-medium text-app-text-secondary">{tc("jdLabel")}</Text>
                <Textarea label={tc("jdLabel")} class="min-h-28" placeholder={tc("jdPlaceholder")} value={jobDescription()} onChange={jobDescription.set} />
              </View>
            </View>
          }
        >
          <View class="rounded-xl border border-app-border bg-app-surface-muted/50 p-4">
            <Text class="text-[13.5px] leading-relaxed text-app-text-secondary">
              {result()}
            </Text>
          </View>
        </If>
        <If when={error()}>
          <Text role="alert" class="mt-3 text-sm text-app-status-danger">
            {error()}
          </Text>
        </If>
      </Scroll>
    </Dialog>
  );
}
