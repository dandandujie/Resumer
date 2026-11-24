import { effect, Scroll, type ScrollRef, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import { createAIChat, createMessagePagination, textOf } from "../../lib/ai/chat";
import * as api from "../../lib/api";
import { useEditorStore } from "../../stores/editor-store";
import { logError } from "../../stores/error-log-store";
import { useSettingsStore } from "../../stores/settings-store";
import { useUIStore } from "../../stores/ui-store";
import { Button } from "../../ui/Button";
import { Popover } from "../../ui/Controls";
import { Icon } from "../../ui/Icon";
import { PAGE_SCROLLBAR } from "../../ui/Scrollbars";
import { AIInput } from "./AIInput";
import { AIMessage, TypingDots } from "./AIMessage";

interface ChatSession {
  id: string;
  title: string;
  updatedAt: Date | number | null;
}

const ta = (key: string) => t(`ai.${key}`);
const NEW_SESSION_TITLE = "新对话";
const TITLE_LIMIT = 50;
/** 距底部不超过这个距离时，新内容到来会继续贴底。 */
const NEAR_BOTTOM = 80;
/** 滚到距顶部这个距离以内时加载更早的消息。 */
const NEAR_TOP = 50;
/** 远大于任何对话高度的偏移：滚到底。 */
const SCROLL_END = 1e7;

function formatTime(date: Date | number | null) {
  if (!date) return "";
  // 库里的时间戳是秒；小于 1e12 的数值按秒处理。
  const d = date instanceof Date ? date : new Date(date < 1e12 ? date * 1000 : date);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 简历对话：会话历史、消息列表与输入区。改稿以提案卡呈现，采纳后才进入工作稿。 */
export function AIChat(props: { resumeId: string }) {
  const resumeId = props.resumeId;
  const selectedModel = signal<string | undefined>(undefined);
  const sessions = signal<ChatSession[]>([]);
  const activeSessionId = signal<string | undefined>(undefined);
  const sessionsLoaded = signal(false);
  const historyOpen = signal(false);
  const pagination = createMessagePagination();
  let scroll: ScrollRef | undefined;
  let nearBottom = true;

  const settings = () => useSettingsStore();
  const activeChannel = () => settings().channels.find((c) => c.id === settings().activeChannelId);
  // 模型选择只展示当前渠道的常用模型；没配常用列表就提示去设置。
  const shownModels = () => activeChannel()?.models ?? [];
  const needsModelSetup = () => !!activeChannel()?.apiKey.trim() && shownModels().length === 0;
  const effectiveModel = () => (selectedModel() && shownModels().includes(selectedModel()!) ? selectedModel() : settings().aiModel);

  const chat = createAIChat({ resumeId, sessionId: activeSessionId, selectedModel: effectiveModel });
  const failed = (cause: unknown) => logError(ta("errorMessage"), String((cause as Error)?.message || cause));

  const open = async (sessionId: string) => {
    activeSessionId.set(sessionId);
    chat.setMessages(await pagination.loadInitial(sessionId));
  };
  const createSession = async () => {
    try {
      const session = await api.getChatSession(await api.createChatSession(resumeId));
      if (!session) return;
      sessions.update((list) => [{ id: session.id, title: session.title, updatedAt: session.updatedAt }, ...list]);
      activeSessionId.set(session.id);
      pagination.reset();
      chat.setMessages([]);
    } catch (cause) {
      failed(cause);
    }
  };
  void (async () => {
    try {
      const list = (await api.listChatSessions(resumeId)) as ChatSession[];
      sessions.set(list);
      if (list.length > 0) await open(list[0].id);
      else await createSession();
    } catch (cause) {
      failed(cause);
    } finally {
      sessionsLoaded.set(true);
    }
  })();

  const switchSession = (sessionId: string) => {
    historyOpen.set(false);
    if (sessionId !== activeSessionId()) void open(sessionId).catch(failed);
  };
  const deleteSession = async (sessionId: string) => {
    try {
      await api.deleteChatSession(sessionId);
      sessions.update((list) => list.filter((s) => s.id !== sessionId));
      if (sessionId !== activeSessionId()) return;
      const next = sessions()[0];
      if (next) await open(next.id);
      else await createSession();
    } catch (cause) {
      failed(cause);
    }
  };

  const rollback = async (messageId: string) => {
    const sessionId = activeSessionId();
    if (!sessionId) return;
    await api.truncateChatMessages(sessionId, messageId);
    chat.setMessages(await pagination.loadInitial(sessionId));
  };
  const editResend = (messageId: string, text: string) => void rollback(messageId).then(() => chat.input.set(text), failed);
  const regenerate = (assistantId: string) => {
    const list = chat.messages();
    const question = list.slice(0, list.findIndex((m) => m.id === assistantId)).findLast((m) => m.role === "user");
    if (!question) return;
    const text = textOf(question);
    void rollback(question.id).then(() => (text.trim() ? chat.send(text) : undefined), failed);
  };

  effect(() => {
    const message = chat.error()?.message;
    if (message === undefined) return;
    if (message.includes("ETIMEDOUT") || message.includes("Cannot connect")) logError(ta("errorMessage"), "API 连接超时，请检查网络或 API 配置");
    else if (message.includes("No tool call found")) logError(ta("errorMessage"), "AI 模型返回了无效的工具调用，请重试");
    else logError(ta("errorMessage"), message || ta("errorMessage"));
  });
  // 别处带过来的待发指令（语法检查一键修复、JD 优化）：只在对应简历的编辑器里发出，不匹配的丢弃。
  effect(() => {
    const pending = useEditorStore().pendingAiMessage;
    if (!pending || !sessionsLoaded() || !activeSessionId()) return;
    useEditorStore.getState().setPendingAiMessage(null);
    if (!pending.resumeId || pending.resumeId === resumeId) void chat.send(pending.text);
  });

  const displayMessages = () => {
    const current = chat.messages();
    const ids = new Set(current.map((m) => m.id));
    return [...pagination.older().filter((m) => !ids.has(m.id)), ...current];
  };
  effect(() => {
    chat.messages();
    chat.status();
    if (nearBottom) requestAnimationFrame(() => scroll?.scrollTo({ y: SCROLL_END }));
  });

  const submit = () => {
    const text = chat.input().trim();
    // 第一条消息顺带成为会话标题。
    if (text) sessions.update((list) => list.map((s) => (s.id === activeSessionId() && s.title === NEW_SESSION_TITLE ? { ...s, title: text.slice(0, TITLE_LIMIT) } : s)));
    chat.submit();
  };

  return (
    <View testID="ai-chat" class="min-h-0 flex-1">
      <View class="shrink-0 flex-row items-center justify-end gap-1 border-b border-app-border px-4 py-3">
        <Popover
          open={historyOpen()}
          onOpenChange={historyOpen.set}
          align="end"
          class="w-72 p-0"
          trigger={<Button variant="ghost" size="icon-sm" icon="clock" label={zhHistory()} class="size-7" />}
        >
          <Scroll class="max-h-80">
            <Each of={sessions()} key={(session) => session.id}>
              {(session) => (
                <View class="flex-row items-start border-b border-app-border hover:bg-app-hover">
                  <BaseButton onPress={() => switchSession(session().id)} class="min-w-0 flex-1 flex-row items-start gap-3 px-4 py-3 focus:outline-2 focus:outline-app-accent">
                    <Icon name="messageSquare" size={16} color="app-text-muted" />
                    <View class="min-w-0 flex-1">
                      <Text class="truncate text-sm font-medium text-app-text">{session().title}</Text>
                      <Text class="mt-0.5 text-[11px] text-app-text-muted">{formatTime(session().updatedAt)}</Text>
                    </View>
                  </BaseButton>
                  <Button variant="ghost" size="icon-xs" icon="trash2" label={t("common.delete")} class="mt-2.5 mr-2" onPress={() => void deleteSession(session().id)} />
                </View>
              )}
            </Each>
            <If when={sessions().length === 0}>
              <View class="px-4 py-6"><Text class="text-center text-xs text-app-text-muted">{ta("defaultGreeting")}</Text></View>
            </If>
          </Scroll>
        </Popover>
        <Button variant="ghost" size="icon-sm" icon="plus" label={ta("newChat")} class="size-7" onPress={() => void createSession()} />
      </View>
      <Scroll
        ref={scroll}
        scrollbar={PAGE_SCROLLBAR}
        class="min-h-0 flex-1"
        onScroll={(event) => {
          nearBottom = event.contentSize.height - event.offset.y - event.size.height < NEAR_BOTTOM;
          if (event.offset.y < NEAR_TOP && pagination.hasMore() && !pagination.loadingMore()) void pagination.loadMore().catch(failed);
        }}
      >
        <View class="gap-4 p-4">
          <If when={pagination.loadingMore()}>
            <Text class="py-2 text-center text-xs text-app-text-muted">{ta("loadingMore")}</Text>
          </If>
          <If when={pagination.hasMore() && !pagination.loadingMore()}>
            <BaseButton onPress={() => void pagination.loadMore().catch(failed)} class="py-2 focus:outline-2 focus:outline-app-accent">
              <Text class="text-center text-xs text-app-text-muted">{ta("loadMore")}</Text>
            </BaseButton>
          </If>
          <If when={displayMessages().length === 0}>
            <View class="flex-row items-start gap-2 rounded-[10px] border border-app-border bg-app-surface p-4">
              <Icon name="sparkles" size={14} color="app-accent" />
              <Text class="min-w-0 flex-1 text-[13px] leading-relaxed text-app-text-secondary">{ta("defaultGreeting")}</Text>
            </View>
          </If>
          <Each of={displayMessages()} key={(message) => message.id}>
            {(message, index) => (
              <AIMessage
                message={message()}
                streaming={chat.status() === "streaming" && message().role === "assistant" && index() === displayMessages().length - 1}
                onEditResend={editResend}
                onRollback={(id) => void rollback(id).catch(failed)}
                onRegenerate={regenerate}
              />
            )}
          </Each>
          <If when={chat.status() === "submitted"}>
            <View class="flex-row items-center gap-2">
              <TypingDots />
              <Text class="text-xs text-app-text-muted">{ta("thinking")}</Text>
            </View>
          </If>
          <If when={chat.error() && chat.status() === "idle"}>
            <View role="alert" class="rounded-xl border border-app-status-danger/30 bg-app-status-danger/10 px-3 py-2">
              <Text class="text-xs text-app-status-danger">{ta("errorMessage")}</Text>
            </View>
          </If>
        </View>
      </Scroll>
      <AIInput
        input={chat.input()}
        loading={chat.loading()}
        models={shownModels()}
        channels={settings().channels}
        activeChannelId={settings().activeChannelId}
        needsModelSetup={needsModelSetup()}
        effectiveModel={effectiveModel()}
        onChange={chat.input.set}
        onSubmit={submit}
        onSelectChannel={(id) => {
          useSettingsStore.getState().selectChannel(id);
          selectedModel.set(undefined);
        }}
        onModelChange={selectedModel.set}
        onOpenSettings={() => {
          useUIStore.getState().setSettingsTab("ai");
          useUIStore.getState().openModal("settings");
        }}
        onStop={chat.stop}
      />
    </View>
  );
}

const zhHistory = () => "历史对话";
