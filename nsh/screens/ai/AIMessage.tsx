import { cleanup, effect, openUrl, Scroll, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import { API_KEY_MISSING, textOf } from "../../lib/ai/chat";
import * as api from "../../lib/api";
import { logError } from "../../stores/error-log-store";
import { isMutationTool, useProposalsStore } from "../../stores/proposals-store";
import { useUIStore } from "../../stores/ui-store";
import type { MessagePart, UIMessage } from "../../types/chat";
import { Icon, type IconName } from "../../ui/Icon";
import { toast } from "../../ui/Toast";
import { Markdown } from "./Markdown";
import { AIProposalCard, KnowledgeProposalCard } from "./ProposalCards";

type ToolPart = Extract<MessagePart, { type: "tool" }>;
const ta = (key: string) => t(`ai.${key}`);
const SOURCE_LIMIT = 5;
const SECOND_MS = 1000;

/** 助手消息在第一个字到来前没有可显示的内容：不画空气泡，由“思考中”提示覆盖这段时间。 */
const hasRenderableContent = (message: UIMessage) => (message.parts || []).some((p) => (p.type === "text" || p.type === "reasoning" ? p.text.trim().length > 0 : true));

const cleanAssistantText = (text: string) =>
  text.replace(/^.*You[’']ve used\s+~?\d+[×x]\s+more tokens than Animal Farm\.\s*$/gim, "").replace(/\bdashboard\.thinking\b/g, "").trim();

/** 三个依次跳动的小点：等待或思考中。 */
export function TypingDots(props: { size?: number }) {
  return (
    <View class="flex-row gap-1">
      <Each of={[0, 150, 300]}>
        {(delay) => <View class="animate-bounce rounded-full bg-app-accent motion-reduce:animate-none" style={{ width: props.size ?? 6, height: props.size ?? 6, animationDelay: `${delay()}ms` }} />}
      </Each>
    </View>
  );
}

function WebSearchSources(props: { result: unknown }) {
  const results = () => {
    const value = props.result && typeof props.result === "object" ? (props.result as { results?: unknown }).results : null;
    return (Array.isArray(value) ? value : []).filter((item) => item && typeof item === "object").slice(0, SOURCE_LIMIT) as { title?: string; url?: string; content?: string }[];
  };
  const save = async (source: { title?: string; url?: string; content?: string }) => {
    const slug = (source.title || "web-source").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "web-source";
    const text = `# ${source.title || source.url}\n\n${ta("sourceOrigin")}: ${source.url || ""}\n\n${source.content || ""}`;
    try {
      await api.knowledgeIngestFile(Array.from(new TextEncoder().encode(text)), `${slug}.md`);
      toast.success(ta("savedToKnowledge"));
    } catch (error) {
      logError(ta("saveToKnowledgeFailed"), String((error as Error)?.message || error));
    }
  };
  return (
    <If when={results().length > 0}>
      <View class="my-2 gap-1.5 rounded-lg border border-app-border bg-app-surface p-2">
        <Text class="text-xs font-medium text-app-text">{ta("sources")}</Text>
        <Each of={results()}>
          {(source) => (
            <View class="rounded px-1.5 py-1 hover:bg-app-hover">
              <BaseButton onPress={() => source().url && void openUrl(source().url!)} class="items-start focus:outline-2 focus:outline-app-accent">
                <Text class="truncate text-xs font-medium text-app-text">{source().title || source().url || ""}</Text>
                <Text class="line-clamp-2 text-xs text-app-text-muted">
                  {source().content || ""}
                </Text>
              </BaseButton>
              <BaseButton onPress={() => void save(source())} class="mt-1 self-start focus:outline-2 focus:outline-app-accent">
                <Text class="text-[11px] text-app-text-muted hover:text-app-text">{ta("saveToKnowledge")}</Text>
              </BaseButton>
            </View>
          )}
        </Each>
      </View>
    </If>
  );
}

function ToolBlock(props: { part: ToolPart }) {
  const part = () => props.part;
  const pendingProposal = () => !!part().toolCallId && useProposalsStore().proposals.some((p) => p.toolCallId === part().toolCallId);
  const done = () => part().state === "output-available";
  const kind = () => {
    if (part().toolName === "webSearch" && done()) return "sources";
    if (part().toolName === "knowledgeProposal" && done()) return "knowledge";
    // 待审阅的改稿只以提案卡呈现；已采纳或撤销的改稿、已完成的查询都不再占位。
    if (pendingProposal()) return "proposal";
    if (isMutationTool(part().toolName) || done()) return "none";
    return "pill";
  };
  const knowledge = () => part().result as { path?: string; content?: string; reason?: string };
  return (
    <>
      <If when={kind() === "sources"}>
        <WebSearchSources result={part().result} />
      </If>
      <If when={kind() === "knowledge"}>
        <KnowledgeProposalCard path={knowledge().path || ""} content={knowledge().content || ""} reason={knowledge().reason || ""} />
      </If>
      <If when={kind() === "proposal"}>
        <AIProposalCard toolCallId={part().toolCallId!} />
      </If>
      <If when={kind() === "pill"}>
        <View class="my-1.5 flex-row items-center gap-1.5 self-start rounded-full border border-app-border bg-app-surface-muted px-2.5 py-0.5">
          <Icon name={part().state === "output-error" ? "wandSparkles" : "loaderCircle"} size={10} color="app-accent" />
          <Text class="text-[11px] text-app-text-muted">{`${ta("toolCalling")} ${part().toolName}`}</Text>
        </View>
      </If>
    </>
  );
}

function APIKeyMissingCard() {
  return (
    <View class="gap-2 rounded-xl border border-app-status-warning/30 bg-app-status-warning/10 p-3">
      <View class="flex-row items-center gap-2">
        <Icon name="triangleAlert" size={16} color="app-status-warning" />
        <Text class="text-[13px] font-medium text-app-status-warning">{ta("apiKeyMissing")}</Text>
      </View>
      <Text class="text-xs leading-relaxed text-app-status-warning">{ta("apiKeyMissingHint")}</Text>
      <BaseButton
        onPress={() => {
          useUIStore.getState().setSettingsTab("ai");
          useUIStore.getState().openModal("settings");
        }}
        class="flex-row items-center gap-1.5 self-start rounded-lg bg-app-status-warning/15 px-3 py-1.5 hover:bg-app-status-warning/25 focus:outline-2 focus:outline-app-accent"
      >
        <Icon name="settings" size={14} color="app-status-warning" />
        <Text class="text-xs font-medium text-app-status-warning">{ta("goToSettings")}</Text>
      </BaseButton>
    </View>
  );
}

/** 推理模型的思考过程：思考时展开并计时，正文开始后收起；用户手动切换后以用户为准。 */
function ReasoningBlock(props: { text: string; live: boolean; startedAt?: number; endedAt?: number }) {
  const toggled = signal<boolean | null>(null);
  const now = signal(Date.now());
  let timer: ReturnType<typeof setInterval> | undefined;
  effect(() => {
    clearInterval(timer);
    if (props.live) timer = setInterval(() => now.set(Date.now()), SECOND_MS);
  });
  cleanup(() => clearInterval(timer));
  const open = () => toggled() ?? props.live;
  const elapsed = () => (props.startedAt ? Math.max(1, Math.round(((props.live ? now() : (props.endedAt ?? now())) - props.startedAt) / SECOND_MS)) : null);
  return (
    <If when={props.text.trim()}>
      <View class="mb-2.5">
        <BaseButton onPress={() => toggled.set(!open())} class="flex-row items-center gap-2 py-0.5 focus:outline-2 focus:outline-app-accent">
          <View class={`size-5 items-center justify-center rounded-full ${props.live ? "bg-app-accent-soft/40" : "bg-app-hover/70"}`}>
            <Icon name="brain" size={12} color={props.live ? "app-accent" : "app-text-muted"} />
          </View>
          <Text class="text-[11.5px] font-medium tracking-wide text-app-text-muted">{props.live ? ta("thinkingLive") : ta("thinkingDone")}</Text>
          {elapsed() ? <Text class={`text-[11.5px] tabular-nums ${props.live ? "text-app-accent" : "text-app-text-muted"}`}>{`${elapsed()}s`}</Text> : null}
          {props.live ? <TypingDots size={4} /> : null}
          <View class="ml-auto opacity-40">
            <Icon name={open() ? "chevronUp" : "chevronDown"} size={12} color="app-text-muted" />
          </View>
        </BaseButton>
        <If when={open()}>
          <Scroll class="mt-1.5 max-h-64 rounded-r-lg border-l-2 border-app-accent-soft bg-app-surface-muted/80 py-2 pr-2 pl-3.5">
            <Text class="text-xs leading-[1.8] text-app-text-muted">{props.text}</Text>
          </Scroll>
        </If>
      </View>
    </If>
  );
}

function MessageAction(props: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <BaseButton onPress={props.onPress} accessibilityLabel={props.label} class="flex-row items-center gap-1 rounded-full px-1.5 py-0.5 hover:bg-app-hover focus:outline-2 focus:outline-app-accent">
      <Icon name={props.icon} size={10} color="app-text-muted" />
      <Text class="text-[10px] text-app-text-muted">{props.label}</Text>
    </BaseButton>
  );
}

/** 一条对话消息：用户原话，或助手的正文、思考过程与工具结果。 */
export function AIMessage(props: {
  message: UIMessage;
  /** 正在流式生成的那条助手消息。 */
  streaming?: boolean;
  onEditResend?: (messageId: string, text: string) => void;
  onRollback?: (messageId: string) => void;
  onRegenerate?: (messageId: string) => void;
}) {
  const user = () => props.message.role === "user";
  const parts = () => props.message.parts || [];
  const hasActions = () => !props.streaming && (user() ? !!(props.onEditResend || props.onRollback) : !!props.onRegenerate);
  return (
    <If when={user() || hasRenderableContent(props.message)}>
      <View class={`group gap-2.5 ${user() ? "flex-row-reverse" : "flex-row"}`}>
        <View class={`size-6 shrink-0 items-center justify-center rounded-full ${user() ? "bg-app-hover" : "bg-app-accent-soft"}`}>
          <Icon name={user() ? "user" : "bot"} size={12} color="app-text-secondary" />
        </View>
        <View class={`min-w-0 shrink gap-1 ${user() ? "items-end" : "items-start"}`}>
          <View class={`min-w-0 max-w-full rounded-lg px-3 py-2.5 ${user() ? "bg-app-surface" : "border border-app-border bg-app-surface-muted"}`}>
            <If
              when={!user()}
              else={<Text class="text-[13px] leading-relaxed text-app-text">{textOf(props.message)}</Text>}
            >
              <Each of={parts()}>
                {(part, index) => (
                  <>
                    <If when={part().type === "text" ? cleanAssistantText((part() as { text: string }).text) : ""}>
                      {(text) => (
                        <If when={text() !== API_KEY_MISSING} else={<APIKeyMissingCard />}>
                          <Markdown text={text()} streaming={props.streaming} />
                        </If>
                      )}
                    </If>
                    <If when={part().type === "reasoning"}>
                      <ReasoningBlock
                        text={(part() as { text: string }).text}
                        live={!!props.streaming && index() === parts().length - 1}
                        startedAt={(part() as { startedAt?: number }).startedAt}
                        endedAt={(part() as { endedAt?: number }).endedAt}
                      />
                    </If>
                    <If when={part().type === "tool"}>
                      <ToolBlock part={part() as ToolPart} />
                    </If>
                  </>
                )}
              </Each>
            </If>
          </View>
          <If when={hasActions()}>
            <View class="flex-row items-center gap-1 px-1 opacity-0 transition-opacity group-hover:opacity-100">
              {user() && props.onEditResend ? <MessageAction icon="pencil" label={ta("editResend")} onPress={() => props.onEditResend!(props.message.id, textOf(props.message))} /> : null}
              {user() && props.onRollback ? <MessageAction icon="scissors" label="回退到此前" onPress={() => props.onRollback!(props.message.id)} /> : null}
              {!user() && props.onRegenerate ? <MessageAction icon="rotateCcw" label="重新生成" onPress={() => props.onRegenerate!(props.message.id)} /> : null}
            </View>
          </If>
        </View>
      </View>
    </If>
  );
}
