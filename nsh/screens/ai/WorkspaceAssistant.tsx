import { keymap, Scroll, signal, Text, View } from "nsh";
import { Button as BaseButton, Input as BaseInput } from "nsh/base";
import * as api from "../../lib/api";
import { localStorage } from "../../lib/local-storage";
import { FIELD_LABELS, VALUE_LABELS } from "../../lib/workspace-actions";
import { useSettingsStore } from "../../stores/settings-store";
import { useUIStore } from "../../stores/ui-store";
import { Button } from "../../ui/Button";
import { Disclosure } from "../../ui/Controls";
import { Icon } from "../../ui/Icon";
import { Reveal } from "../../ui/Motion";
import { Dialog } from "../../ui/Overlay";

const KIND_LABELS: Record<api.WorkspaceAction["kind"], string> = {
  application: "投递记录",
  interview: "面试轮次",
  outcome: "投递结果",
  collection: "资料集",
  mock: "模拟面试",
  wiki: "Wiki 页面",
};
const INVITATIONS: Partial<Record<api.WorkspaceScope, string>> = {
  activity: "说一句，记下投递进展",
  application: "补充进展，或一起准备面试",
  library: "问问这些资料",
};
/** 随请求带上的最近几轮讨论。 */
const CONVERSATION_TURNS = 6;
const inputStorageKey = (key: string) => `resumer_assistant_input:${key}`;

interface Turn {
  question: string;
  reply: string;
  actions: api.WorkspaceAction[];
  applied: boolean;
}
interface Reader {
  title: string;
  content: string;
  assetId?: string;
  next?: number | null;
}

/** 当前任务里的自然语言助手：默认只是一句邀请，表达意图后才展开；建议先审阅再采纳。 */
export function WorkspaceAssistant(props: {
  scope: api.WorkspaceScope;
  context: () => unknown;
  requestContext?: (base: unknown) => unknown;
  targetLabel?: (action: api.WorkspaceAction, base: unknown) => string;
  placeholder: string;
  examples?: string[];
  onApply?: (actions: api.WorkspaceAction[], base: unknown) => Promise<void>;
  onRead?: (source: api.WorkspaceCitation) => void;
  onSaveAnswer?: (answer: api.WorkspaceAnswer) => Promise<void>;
  title?: string;
  /** 给出后，未发出的输入按这个键暂存，离开再回来仍在。 */
  inputKey?: string;
}) {
  const title = () => props.title ?? "用一句话整理";
  const text = signal(props.inputKey ? localStorage.getItem(inputStorageKey(props.inputKey)) || "" : "");
  const open = signal(false);
  const busy = signal(false);
  const applying = signal(false);
  const error = signal("");
  const engaged = signal(props.scope === "upload" || props.scope === "wiki");
  const proposal = signal<{ answer: api.WorkspaceAnswer; base: unknown } | null>(null);
  const applied = signal(false);
  const reader = signal<Reader | null>(null);
  const history = signal<Turn[]>([]);
  const earlierOpen = signal(false);
  let focused = false;

  const configured = () => Boolean(useSettingsStore().aiApiKey.trim() && useSettingsStore().aiBaseURL.trim());
  const setText = (value: string) => {
    text.set(value);
    if (props.inputKey) localStorage.setItem(inputStorageKey(props.inputKey), value);
  };
  const fail = (cause: unknown) => error.set((cause as Error)?.message || String(cause));

  const read = async (citation: api.WorkspaceCitation) => {
    if (props.onRead) return props.onRead(citation);
    try {
      if (citation.path) reader.set({ title: citation.title, content: await api.knowledgeRead(citation.path) });
      else if (citation.assetId) {
        const result = await api.libraryReadAsset(citation.assetId, citation.offset || 0);
        reader.set({ title: citation.title, content: result.content, assetId: citation.assetId, next: result.nextOffset });
      }
    } catch (cause) {
      fail(cause);
    }
  };
  const readOn = async () => {
    const current = reader();
    if (!current?.assetId || current.next == null) return;
    try {
      const result = await api.libraryReadAsset(current.assetId, current.next);
      reader.set({ ...current, content: `${current.content}\n${result.content}`, next: result.nextOffset });
    } catch (cause) {
      fail(cause);
    }
  };

  const ask = async () => {
    if (!text().trim() || busy() || applying()) return;
    if (!configured()) {
      useUIStore.getState().setSettingsTab("ai");
      useUIStore.getState().openModal("settings");
      return;
    }
    busy.set(true);
    error.set("");
    open.set(true);
    try {
      const question = text().trim();
      // 记下提问时的上下文：采纳时据此判断这期间数据有没有被改过。
      const base = JSON.parse(JSON.stringify(props.context()));
      const now = new Date();
      const pad = (value: number) => String(value).padStart(2, "0");
      const answer = await api.workspaceAssist(props.scope, question, {
        ...((props.requestContext ? props.requestContext(base) : base) as object),
        conversation: history().slice(-CONVERSATION_TURNS),
        today: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      answer.question = answer.question || question;
      proposal.set({ answer, base });
      applied.set(false);
      history.update((turns) => [...turns, { question, reply: answer.reply, actions: answer.actions, applied: false }]);
      setText("");
    } catch (cause) {
      fail(cause);
    } finally {
      busy.set(false);
    }
  };
  /** 采纳或沉淀本次结果；成功后把这一轮标为已应用。 */
  const settle = async (work: () => Promise<void>) => {
    applying.set(true);
    error.set("");
    try {
      await work();
      applied.set(true);
      history.update((turns) => turns.map((turn, i) => (i === turns.length - 1 ? { ...turn, applied: true } : turn)));
    } catch (cause) {
      fail(cause);
    } finally {
      applying.set(false);
    }
  };
  keymap.bind({ "mod+enter": () => focused && void ask() });

  const earlier = () => (proposal() ? history().slice(0, -1) : history());
  const collapsed = () => !engaged() && !text() && !proposal() && !error();

  return (
    <If
      when={!collapsed()}
      else={
        <View testID={`assistant-${props.scope}`} class="flex-row items-center">
          <Button
            testID="assistant-invitation"
            variant="ghost"
            size="sm"
            icon="sparkles"
            onPress={() => {
              engaged.set(true);
              open.set(true);
            }}
          >
            {INVITATIONS[props.scope] ?? title()}
          </Button>
        </View>
      }
    >
      <Reveal testID={`assistant-${props.scope}`} class="rounded-xl border border-app-border bg-app-surface">
        <View class="flex-row items-start gap-2 p-3">
          <View class="mt-2">
            <Icon name="sparkles" size={16} color="app-accent" />
          </View>
          <View class="min-w-0 flex-1">
            <BaseInput
              testID="assistant-input"
              multiline
              accessibilityLabel={title()}
              disabled={busy() || applying()}
              value={text()}
              placeholder={props.placeholder}
              onChange={({ value }) => setText(value)}
              onFocus={() => {
                focused = true;
                open.set(true);
              }}
              onBlur={() => (focused = false)}
              class={`p-1 text-xs leading-[1.6] text-app-text placeholder:text-app-text-muted ${open() ? "min-h-[60px]" : "min-h-8"}`}
            />
            <View class="mt-1 flex-row flex-wrap items-center justify-between gap-2">
              <Text class="text-[10px] text-app-text-muted">{busy() ? "正在读取相关资料并整理…" : "想到哪儿说到哪儿，建议看过再采纳。"}</Text>
              <Button testID="assistant-ask" size="xs" variant="primary" icon={busy() ? "loaderCircle" : "arrowUp"} disabled={busy() || applying() || !text().trim()} onPress={() => void ask()}>
                {configured() ? "交给 AI" : "配置 AI"}
              </Button>
            </View>
          </View>
          <Button
            variant="ghost"
            size="icon-xs"
            icon={open() ? "chevronUp" : "chevronDown"}
            label={open() ? "收起自然语言助手" : "展开自然语言助手"}
            onPress={() => {
              if (open() && !text() && !proposal() && !error()) engaged.set(false);
              open.update((value) => !value);
            }}
          />
        </View>
        <If when={error()}>
          <View class="px-3 pb-3">
            <Text role="alert" class="text-xs text-destructive">
              {error()}
            </Text>
          </View>
        </If>
        <If when={!open() && proposal()}>
          <Button variant="ghost" size="xs" class="mx-3 mb-3 self-start" onPress={() => open.set(true)}>
            {applied() ? "查看已采纳的建议" : "继续查看上次建议"}
          </Button>
        </If>
        <If when={open()}>
          <View class="gap-3 border-t border-app-border p-3">
            <If when={!proposal() && !busy() && (props.examples?.length ?? 0) > 0}>
              <View class="flex-row flex-wrap gap-1.5">
                <Each of={props.examples ?? []}>
                  {(example) => (
                    <BaseButton onPress={() => setText(example())} class="max-w-full rounded-md bg-app-surface-muted px-2 py-1 hover:bg-app-hover focus:outline-2 focus:outline-app-accent">
                      <Text class="text-[11px] text-app-text-muted">{example()}</Text>
                    </BaseButton>
                  )}
                </Each>
              </View>
            </If>
            <If when={earlier().length > 0}>
              <Disclosure contentClass="mt-2 gap-2" title={`此前讨论 · ${earlier().length}`} open={earlierOpen()} onToggle={() => earlierOpen.update((value) => !value)}>
                <Each of={earlier()}>
                  {(turn) => (
                    <View class="rounded-md bg-app-surface-muted p-2">
                      <Text class="text-xs font-medium text-app-text">{turn().question}</Text>
                      <Text class="mt-1 text-xs leading-6 text-app-text">{turn().reply}</Text>
                      {turn().applied ? <Text class="text-[10px] text-app-text-muted">相关变更已应用</Text> : null}
                    </View>
                  )}
                </Each>
              </Disclosure>
            </If>
            <If when={proposal()}>
              {(current) => (
                <>
                  <Text class="text-[11px] font-medium text-app-text-muted">{current().answer.question ?? ""}</Text>
                  <Text testID="assistant-answer" class="text-xs leading-6 text-app-text">
                    {current().answer.reply}
                  </Text>
                  <Each of={current().answer.actions}>
                    {(action) => (
                      <View testID="assistant-change" class="rounded-md border border-app-border bg-app-bg p-3">
                        <Text class="mb-1 text-xs font-semibold text-app-text">{props.targetLabel?.(action(), current().base) || KIND_LABELS[action().kind]}</Text>
                        <Text class="mb-2 text-[11px] text-app-text-muted">{action().reason}</Text>
                        <View class="gap-1">
                          <Each of={Object.entries(action().fields)}>
                            {(entry) => (
                              <View class="flex-row gap-3">
                                <Text class="w-[90px] shrink-0 text-xs text-app-text-muted">{FIELD_LABELS[entry()[0]] || entry()[0]}</Text>
                                <Text class="min-w-0 flex-1 text-xs text-app-text">{VALUE_LABELS[String(entry()[1])] || String(entry()[1]) || "（清空）"}</Text>
                              </View>
                            )}
                          </Each>
                        </View>
                      </View>
                    )}
                  </Each>
                  <If when={current().answer.citations.length > 0}>
                    <View class="gap-1.5">
                      <Text class="text-[10px] text-app-text-muted">依据 · 引用原文已校验</Text>
                      <Each of={current().answer.citations}>
                        {(citation) => (
                          <BaseButton onPress={() => void read(citation())} class="items-start rounded-md bg-app-surface-muted/50 p-2 focus:outline-2 focus:outline-app-accent">
                            <View class="flex-row items-center gap-1">
                              <Icon name="fileText" size={12} color="app-text" />
                              <Text class="text-xs font-medium text-app-text">{citation().title}</Text>
                            </View>
                            <Text class="mt-1 line-clamp-3 text-xs text-app-text-muted">{`“${citation().quote}”`}</Text>
                          </BaseButton>
                        )}
                      </Each>
                    </View>
                  </If>
                  <View class="flex-row flex-wrap gap-2">
                    <If when={current().answer.actions.length > 0 && props.onApply}>
                      <Button
                        testID="assistant-apply"
                        size="sm"
                        variant="primary"
                        icon={applying() ? "loaderCircle" : "check"}
                        disabled={busy() || applying() || applied()}
                        onPress={() => void settle(() => props.onApply!(current().answer.actions, current().base))}
                      >
                        {applied() ? "已应用" : "应用这些变更"}
                      </Button>
                    </If>
                    <If when={current().answer.actions.length === 0 && current().answer.citations.length > 0 && props.onSaveAnswer}>
                      <Button size="sm" variant="outline" disabled={busy() || applying() || applied()} onPress={() => void settle(() => props.onSaveAnswer!(current().answer))}>
                        {applied() ? "已沉淀到 Wiki" : "保存为 Wiki 综合页"}
                      </Button>
                    </If>
                    <Button
                      variant="ghost"
                      size="sm"
                      icon="x"
                      disabled={busy() || applying()}
                      onPress={() => {
                        proposal.set(null);
                        applied.set(false);
                      }}
                    >
                      {applied() || current().answer.actions.length === 0 ? "关闭结果" : "放弃本次结果"}
                    </Button>
                  </View>
                </>
              )}
            </If>
          </View>
        </If>
        <Dialog open={!!reader()} width={768} title={reader()?.title ?? ""} description="来源正文 · 可核对回答依据" closeLabel="关闭" onClose={() => reader.set(null)}>
          <Scroll class="min-h-0 shrink">
            <Text class="text-xs leading-6 text-app-text">{reader()?.content ?? ""}</Text>
          </Scroll>
          <If when={reader()?.assetId && reader()?.next != null}>
            <Button variant="outline" onPress={() => void readOn()}>
              继续阅读来源
            </Button>
          </If>
        </Dialog>
      </Reveal>
    </If>
  );
}
