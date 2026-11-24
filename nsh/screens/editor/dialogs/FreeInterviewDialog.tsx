import { cleanup, effect, Scroll, type ScrollRef, signal, Text, View, windowSize } from "nsh";
import { Input as BaseInput } from "nsh/base";
import { t } from "nsh/i18n";
import { appendDelta, type StreamEvent, textOf } from "../../../lib/ai/chat";
import * as api from "../../../lib/api";
import { listen } from "../../../lib/native";
import { generateId } from "../../../lib/utils";
import { assertUnchanged, validateWorkspaceFields } from "../../../lib/workspace-actions";
import { useEditorStore } from "../../../stores/editor-store";
import { logError } from "../../../stores/error-log-store";
import { useJournalStore } from "../../../stores/journal-store";
import { useResumeStore } from "../../../stores/resume-store";
import { useSettingsStore } from "../../../stores/settings-store";
import { useUIStore } from "../../../stores/ui-store";
import type { UIMessage } from "../../../types/chat";
import { Button } from "../../../ui/Button";
import { Disclosure } from "../../../ui/Controls";
import { Input, Label, Select, Textarea } from "../../../ui/Field";
import { Dialog } from "../../../ui/Overlay";
import { PAGE_SCROLLBAR } from "../../../ui/Scrollbars";
import { toast } from "../../../ui/Toast";
import { AIMessage } from "../../ai/AIMessage";
import { WorkspaceAssistant } from "../../ai/WorkspaceAssistant";

const NO_APPLICATION = "__none__";
const SCROLL_END = 1e7;
const JD_CONTEXT_LIMIT = 12000;
const ti = (key: string) => t(`interview.${key}`);
type Setup = { company: string; role: string; round: string; jd: string; focus: string };
const EMPTY: Setup = { company: "", role: "", round: "", jd: "", focus: "" };

/** 自由对话式模拟面试：左侧设置，右侧与面试官逐轮对话；可把这次对话存进投递记录。 */
export function FreeInterviewDialog(props: { open: boolean; onClose: () => void }) {
  const resumeId = () => useResumeStore().currentResume?.id;
  const applications = () => useJournalStore().applications.filter((a) => a.resumeId === resumeId());
  const settings = () => useSettingsStore();
  const applicationId = signal(NO_APPLICATION);
  const setup = signal<Setup>({ ...EMPTY });
  const directionOpen = signal(false);
  // 填过公司、岗位或 JD 时保持展开。收起时标题下多留 12（原界面的 details 如此，下方内容的位置随之而定）。
  const directionShown = () => directionOpen() || !!setup().company || !!setup().role || !!setup().jd;
  const selectedModel = signal<string | undefined>(undefined);
  const messages = signal<UIMessage[]>([]);
  const input = signal("");
  const loading = signal(false);
  let streamId: string | null = null;
  let scroll: ScrollRef | undefined;

  const patch = (change: Partial<Setup>) => setup.update((current) => ({ ...current, ...change }));
  const activeChannel = () => settings().channels.find((c) => c.id === settings().activeChannelId);
  const configuredChannels = () => settings().channels.filter((c) => c.apiKey.trim() && c.baseURL.trim());
  const shortlist = () => activeChannel()?.models ?? [];
  const started = () => messages().length > 0;

  // 从某条投递发起：公司 / 岗位 / JD / 轮次直接带过来（打开时一次性消费）。
  effect(() => {
    const prefill = props.open ? useEditorStore.getState().toolPrefill : null;
    if (!prefill) return;
    applicationId.set(prefill.applicationId ?? NO_APPLICATION);
    setup.set({ company: prefill.company ?? "", role: prefill.role ?? "", jd: prefill.jd ?? "", round: prefill.round ?? "", focus: setup().focus });
    useEditorStore.getState().setToolPrefill(null);
  });
  const applyApplication = (id: string) => {
    applicationId.set(id);
    const app = useJournalStore.getState().applications.find((a) => a.id === id);
    if (!app) return;
    const upcoming = [...app.interviews].filter((r) => r.scheduledAt && Date.parse(r.scheduledAt) >= Date.now()).sort((a, b) => Date.parse(a.scheduledAt!) - Date.parse(b.scheduledAt!))[0];
    patch({ company: app.company, role: app.role, jd: app.jd, round: upcoming?.round || app.interviews.at(-1)?.round || "" });
  };

  const patchLast = (change: (message: UIMessage) => UIMessage) =>
    messages.update((list) => (list.at(-1)?.role === "assistant" ? [...list.slice(0, -1), change(list.at(-1)!)] : list));
  let unlisten: (() => void) | undefined;
  void listen<StreamEvent>("ai-chat-event", ({ payload }) => {
    if (!streamId || payload.streamId !== streamId) return;
    const event = payload.event;
    if (event.type === "textDelta") patchLast((message) => ({ ...message, parts: appendDelta(message.parts, "text", event.text) }));
    else if (event.type === "finish") {
      patchLast((message) => (textOf(message) || !event.finalText ? { ...message, content: textOf(message) } : { ...message, parts: [{ type: "text", text: event.finalText }], content: event.finalText }));
      streamId = null;
      loading.set(false);
    } else if (event.type === "error") {
      streamId = null;
      loading.set(false);
      logError(ti("title"), typeof event.message === "string" ? event.message : "");
    }
  }).then((stop) => (unlisten = stop));
  cleanup(() => unlisten?.());
  effect(() => {
    messages();
    requestAnimationFrame(() => scroll?.scrollTo({ y: SCROLL_END }));
  });

  const runTurn = async (history: UIMessage[]) => {
    if (configuredChannels().length === 0) return useUIStore.getState().openModal("settings");
    streamId = generateId();
    loading.set(true);
    messages.set([...history, { id: generateId(), role: "assistant", parts: [{ type: "text", text: "" }] }]);
    try {
      const { company, role, jd, round } = setup();
      await api.interviewChat({ streamId, messages: history.map((m) => ({ role: m.role, content: textOf(m) })), resumeId: resumeId(), company, role, jd, round, selectedModel: selectedModel() });
    } catch (error) {
      streamId = null;
      loading.set(false);
      logError(ti("title"), (error as Error)?.message || String(error));
    }
  };
  const userMessage = (text: string): UIMessage => ({ id: generateId(), role: "user", parts: [{ type: "text", text }] });
  const start = () => void runTurn([userMessage(ti("startTrigger") + (setup().focus ? `\n本次练习要求：${setup().focus}` : ""))]);
  const send = () => {
    if (!started() || !input().trim() || loading()) return;
    void runTurn([...messages().filter((m) => textOf(m)), userMessage(input())]);
    input.set("");
  };
  const stop = () => {
    if (!streamId) return;
    void api.cancelAiStream(streamId);
    streamId = null;
    loading.set(false);
  };
  const reset = () => {
    stop();
    messages.set([]);
  };
  const saveToJournal = async () => {
    const id = resumeId();
    if (!id || !started()) return;
    const answered = messages().filter((m) => m.role === "assistant" && textOf(m).trim());
    // 用户以“结束/复盘/评价”收尾时，面试官最后一条是总评，作为反馈存档。
    const lastUser = messages().findLast((m) => m.role === "user");
    const feedback = lastUser && /结束|复盘|评价/.test(textOf(lastUser)) && answered.length ? textOf(answered.at(-1)!) : "";
    try {
      await useJournalStore.getState().addMock({
        resumeId: id,
        applicationId: applicationId() === NO_APPLICATION ? null : applicationId(),
        company: setup().company.trim(),
        role: [setup().role.trim(), setup().round.trim()].filter(Boolean).join(" · "),
        feedback,
        transcript: messages().map((m) => `【${m.role === "user" ? "我" : "面试官"}】${textOf(m)}`).join("\n\n"),
      });
      toast.success(ti("archived"));
    } catch (error) {
      logError(ti("title"), (error as Error)?.message || String(error));
    }
  };
  const applyAssistant = async (actions: api.WorkspaceAction[], base: unknown) => {
    if (started()) throw Error("面试已经开始，请先结束本次练习");
    const { company, role, round, jd, focus } = base as Setup;
    assertUnchanged({ company, role, round, jd, focus }, setup());
    const next = { ...setup() };
    for (const action of actions) {
      validateWorkspaceFields(action);
      if (action.kind !== "mock") throw Error("不是模拟面试设置");
      for (const [key, value] of Object.entries(action.fields)) if (key in next) next[key as keyof Setup] = String(value);
    }
    setup.set(next);
  };

  return (
    <Dialog open={props.open} flush width={900} height={windowSize().height * 0.8} title={ti("title")} closeLabel={t("common.cancel")} onClose={props.onClose}>
      <If when={!started()}>
        <View class="shrink-0 border-b border-app-border p-3">
          <WorkspaceAssistant
            scope="mock"
            title="描述你想怎么练"
            placeholder="例如：按字节前端二面来练，重点追问我的项目架构，每次只问一道题…"
            examples={["根据我的投递记录帮我准备一次二面练习"]}
            context={() => ({ ...setup(), applications: applications().map((a) => ({ id: a.id, company: a.company, role: a.role, jd: a.jd.slice(0, JD_CONTEXT_LIMIT), interviews: a.interviews })) })}
            onApply={applyAssistant}
          />
        </View>
      </If>
      <View class="min-h-0 flex-1 flex-row">
        <Scroll scrollbar={PAGE_SCROLLBAR} class="w-[260px] shrink-0 border-r border-app-border">
          <View class="gap-3 p-4">
            <If when={applications().length > 0}>
              <View class="gap-1.5">
                <Label small>{ti("application")}</Label>
                <Select
                  size="sm"
                  label={ti("application")}
                  value={applicationId()}
                  disabled={started()}
                  options={[{ value: NO_APPLICATION, label: ti("applicationNone") }, ...applications().map((a) => ({ value: a.id, label: [a.company, a.role].filter(Boolean).join(" · ") || ti("applicationUntitled") }))]}
                  onChange={applyApplication}
                />
              </View>
            </If>
            <View class="rounded-lg bg-app-surface-muted p-3"><Text class="text-xs leading-6 text-app-text-muted">可以直接开始，面试官会先围绕简历提问。选择投递记录可自动带入公司与岗位。</Text></View>
            <If when={!started()}>
              <View>
                <Text class="text-xs text-app-text">练习重点（可选）</Text>
                <Textarea value={setup().focus} placeholder="追问项目取舍、系统设计，或先从基础题开始" onChange={(focus) => patch({ focus })} />
              </View>
            </If>
            <Disclosure
              tone="app-text"
              titleClass="font-medium"
              class={directionShown() ? "" : "pb-3"}
              contentClass="mt-5 gap-3"
              title="补充面试方向（可选）"
              open={directionShown()}
              onToggle={() => directionOpen.update((value) => !value)}
            >
              <Each of={["company", "role", "round"] as const}>
                {(key) => (
                  <View class="gap-1.5">
                    <Label small>{ti(key())}</Label>
                    <Input value={setup()[key()]} placeholder={ti(`${key()}Placeholder`)} disabled={started()} onChange={(value) => patch({ [key()]: value })} />
                  </View>
                )}
              </Each>
              <View class="gap-1.5">
                <Label small>{ti("jd")}</Label>
                <Textarea class="min-h-[120px]" value={setup().jd} placeholder={ti("jdPlaceholder")} disabled={started()} onChange={(jd) => patch({ jd })} />
              </View>
            </Disclosure>
            <View class="gap-1.5">
              <Label small>{ti("channel")}</Label>
              <If
                when={configuredChannels().length > 0}
                else={
                  <Button variant="outline" size="sm" class="w-full" onPress={() => useUIStore.getState().openModal("settings")}>
                    {ti("needChannel")}
                  </Button>
                }
              >
                <Select
                  size="sm"
                  label={ti("channel")}
                  value={settings().activeChannelId ?? ""}
                  options={configuredChannels().map((c) => ({ value: c.id, label: c.name }))}
                  onChange={(id) => {
                    useSettingsStore.getState().selectChannel(id);
                    selectedModel.set(undefined);
                  }}
                />
              </If>
            </View>
            <If when={configuredChannels().length > 0 && shortlist().length > 0}>
              <View class="gap-1.5">
                <Label small>{ti("model")}</Label>
                <Select size="sm" label={ti("model")} value={selectedModel() || activeChannel()?.model || ""} options={shortlist().map((m) => ({ value: m, label: m }))} onChange={selectedModel.set} />
              </View>
            </If>
            <View class="mt-1 gap-2">
              <Button testID="interview-start" icon={started() ? "rotateCcw" : "play"} class="w-full" disabled={loading() && !started()} onPress={() => (started() ? reset() : start())}>
                {started() ? ti("restart") : ti("start")}
              </Button>
              <If when={started()}>
                <Button variant="outline" icon="bookmarkPlus" class="w-full" disabled={loading()} onPress={() => void saveToJournal()}>
                  {ti("saveToJournal")}
                </Button>
              </If>
            </View>
          </View>
        </Scroll>
        <View class="min-w-0 flex-1">
          <If
            when={started()}
            else={
              <View class="min-h-0 flex-1 items-center justify-center px-10 py-4">
                <Text class="text-center text-[13px] text-app-text-muted">{ti("emptyHint")}</Text>
              </View>
            }
          >
            <Scroll scrollbar={PAGE_SCROLLBAR} ref={scroll} class="min-h-0 flex-1">
              <View class="gap-4 p-4">
                <Each of={messages()} key={(message) => message.id}>
                  {(message, index) => <AIMessage message={message()} streaming={loading() && message().role === "assistant" && index() === messages().length - 1} />}
                </Each>
              </View>
            </Scroll>
          </If>
          <View class="shrink-0 flex-row items-end gap-2 border-t border-app-border p-3">
            <BaseInput
              multiline
              submitBehavior="submit"
              value={input()}
              disabled={!started()}
              accessibilityLabel={ti("answerPlaceholder")}
              placeholder={started() ? ti("answerPlaceholder") : ti("startFirst")}
              onChange={({ value }) => input.set(value)}
              onSubmit={send}
              class="min-h-[58px] max-h-40 flex-1 rounded-lg border border-app-border px-3 py-2 text-sm text-app-text focus:border-app-text-muted disabled:opacity-50"
            />
            <If when={loading()} else={<Button size="icon-sm" icon="send" label="发送" class="size-10" disabled={!started() || !input().trim()} onPress={send} />}>
              <Button size="icon-sm" variant="outline" icon="square" label={t("ai.stopGenerate")} class="size-10" onPress={stop} />
            </If>
          </View>
        </View>
      </View>
    </Dialog>
  );
}
