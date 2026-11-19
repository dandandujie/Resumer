import { cleanup, signal } from "nsh";
import * as api from "../api";
import { listen } from "../native";
import { generateId } from "../utils";
import { isMutationTool, useProposalsStore } from "../../stores/proposals-store";
import { useResumeStore } from "../../stores/resume-store";
import type { MessagePart, UIMessage } from "../../types/chat";
import type { ResumeSection } from "../../types/resume";
import { dbMessagesToUIMessages } from "./utils";

export type ChatStatus = "idle" | "submitted" | "streaming";
/** 界面里代替助手回复的标记：尚未配置 AI 服务。 */
export const API_KEY_MISSING = "__API_KEY_MISSING__";
/** 流式文字合并刷新的间隔：服务每秒可推上百个片段，逐个刷新会拖慢整个对话列表。 */
const FLUSH_INTERVAL_MS = 40;
const PAGE_SIZE = 50;

export interface StreamEvent {
  streamId: string;
  event:
    | { type: "textDelta"; text: string }
    | { type: "reasoningDelta"; text: string }
    | { type: "toolCallStart"; id: string; name: string }
    | { type: "toolCallArgs"; id: string; args: unknown }
    | { type: "toolResult"; id: string; name: string; result: unknown }
    | { type: "knowledgeProposal"; path: string; content: string; reason: string; proposalId: string }
    | { type: "finish"; finalText: string }
    | { type: "error"; message: string };
}

export const textOf = (message: UIMessage) =>
  message.content || (message.parts || []).filter((p) => p.type === "text").map((p) => (p as { text: string }).text).join("");

/** 把一段流式文字接到最后一条助手消息上；思考片段在正文开始时收尾。 */
export function appendDelta(parts: MessagePart[], kind: "text" | "reasoning", chunk: string): MessagePart[] {
  const next = [...parts];
  const last = next[next.length - 1];
  if (last?.type === kind) next[next.length - 1] = { ...last, text: last.text + chunk };
  else {
    if (kind === "text" && last?.type === "reasoning" && !last.endedAt) next[next.length - 1] = { ...last, endedAt: Date.now() };
    next.push(kind === "text" ? { type: "text", text: chunk } : { type: "reasoning", text: chunk, startedAt: Date.now() });
  }
  return next;
}

/** 简历对话：消息、流式状态与改稿提案的登记。在组件里创建，随组件销毁取消订阅。 */
export function createAIChat(options: { resumeId: string; sessionId: () => string | undefined; selectedModel: () => string | undefined }) {
  const input = signal("");
  const messages = signal<UIMessage[]>([]);
  const localMessages = signal<UIMessage[]>([]);
  const status = signal<ChatStatus>("idle");
  const error = signal<Error | null>(null);
  let streamId: string | null = null;
  let assistantId: string | null = null;
  let inFlight = false;
  let sentText = "";
  let textBuffer = "";
  let reasoningBuffer = "";
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  // 改稿工具开始时记下当时的模块，结果回来后与之组成可审阅的提案。
  const pendingMutations = new Map<string, { name: string; beforeSections: ResumeSection[]; args: Record<string, unknown>; messageId: string }>();

  const patchAssistant = (change: (parts: MessagePart[]) => MessagePart[]) =>
    messages.update((list) => list.map((message) => (message.id === assistantId ? { ...message, parts: change(message.parts) } : message)));
  const flush = () => {
    if (flushTimer !== null) clearTimeout(flushTimer);
    flushTimer = null;
    // 思考片段先于正文落下，保证思考块总在它产出的回答之前。
    const reasoning = reasoningBuffer;
    const text = textBuffer;
    reasoningBuffer = "";
    textBuffer = "";
    if (reasoning) patchAssistant((parts) => appendDelta(parts, "reasoning", reasoning));
    if (text) patchAssistant((parts) => appendDelta(parts, "text", text));
  };
  const patchTool = (parts: MessagePart[], id: string, change: (part: MessagePart) => MessagePart) => {
    const index = parts.findLastIndex((part) => part.type === "tool" && part.toolCallId === id);
    return index < 0 ? parts : parts.map((part, i) => (i === index ? change(part) : part));
  };

  const onEvent = ({ payload }: { payload: StreamEvent }) => {
    const event = payload?.event;
    if (!event || (event.type !== "knowledgeProposal" && payload.streamId !== streamId)) return;
    if (event.type === "textDelta" || event.type === "reasoningDelta") {
      if (event.type === "textDelta") textBuffer += event.text;
      else reasoningBuffer += event.text;
      status.set("streaming");
      flushTimer ??= setTimeout(flush, FLUSH_INTERVAL_MS);
      return;
    }
    // 其它事件到来前先落下缓冲的文字，保持先后顺序。
    flush();
    if (event.type === "knowledgeProposal") {
      patchAssistant((parts) => [...parts, { type: "tool", toolName: "knowledgeProposal", toolCallId: event.proposalId, args: {}, result: event, state: "output-available" }]);
    } else if (event.type === "toolCallStart") {
      patchAssistant((parts) => [...parts, { type: "tool", toolName: event.name, toolCallId: event.id, args: {}, state: "input-available" }]);
      if (isMutationTool(event.name) && assistantId) {
        const beforeSections = useResumeStore.getState().sections.map((s) => ({ ...s, content: JSON.parse(JSON.stringify(s.content)) }));
        pendingMutations.set(event.id, { name: event.name, beforeSections, args: {}, messageId: assistantId });
      }
    } else if (event.type === "toolCallArgs") {
      patchAssistant((parts) => patchTool(parts, event.id, (part) => ({ ...part, args: event.args }) as MessagePart));
      const pending = pendingMutations.get(event.id);
      if (pending) pending.args = (event.args as Record<string, unknown>) || {};
    } else if (event.type === "toolResult") {
      patchAssistant((parts) => patchTool(parts, event.id, (part) => ({ ...part, result: event.result, state: "output-available" }) as MessagePart));
      const pending = pendingMutations.get(event.id);
      pendingMutations.delete(event.id);
      const result = event.result as { proposalOnly?: boolean; beforeSections?: ResumeSection[]; afterSections?: ResumeSection[] };
      if (pending && result?.proposalOnly && Array.isArray(result.afterSections)) {
        useProposalsStore.getState().addProposal({
          id: event.id,
          resumeId: options.resumeId,
          messageId: pending.messageId,
          toolName: pending.name,
          toolCallId: event.id,
          args: pending.args,
          beforeSections: result.beforeSections || pending.beforeSections,
          afterSections: result.afterSections,
          createdAt: Date.now(),
        });
      }
    } else if (event.type === "finish") {
      status.set("idle");
    } else {
      error.set(new Error(event.message));
      input.update((current) => current || sentText);
      status.set("idle");
    }
  };
  let unlisten: (() => void) | undefined;
  void listen<StreamEvent>("ai-chat-event", onEvent).then((stop) => (unlisten = stop));
  cleanup(() => {
    unlisten?.();
    if (flushTimer !== null) clearTimeout(flushTimer);
  });

  const send = async (text: string) => {
    if (inFlight || !text.trim()) return;
    inFlight = true;
    sentText = text;
    error.set(null);
    const previous = messages();
    const userMessage: UIMessage = { id: generateId(), role: "user", parts: [{ type: "text", text }], content: text };
    const assistantMessage: UIMessage = { id: generateId(), role: "assistant", parts: [] };
    messages.set([...previous, userMessage, assistantMessage]);
    assistantId = assistantMessage.id;
    streamId = generateId();
    status.set("streaming");
    try {
      // 投递上下文由核心直接从库里读，界面不拼字符串。
      await api.aiChat({
        streamId,
        messages: [...previous, userMessage].map((m) => ({ role: m.role, content: textOf(m) })),
        resumeId: options.resumeId,
        sessionId: options.sessionId(),
        selectedModel: options.selectedModel(),
        draft: useResumeStore.getState().currentResume,
      });
    } catch (cause) {
      error.set(cause instanceof Error ? cause : new Error(String(cause)));
      input.update((current) => current || text);
      status.set("idle");
    } finally {
      inFlight = false;
    }
  };
  const submit = () => {
    const text = input();
    if (!text.trim() || inFlight) return;
    if (!api.isAIConfigured()) {
      localMessages.update((list) => [
        ...list,
        { id: generateId(), role: "user", parts: [{ type: "text", text }] },
        { id: generateId(), role: "assistant", parts: [{ type: "text", text: API_KEY_MISSING }] },
      ]);
      return;
    }
    localMessages.set([]);
    void send(text);
    input.set("");
  };

  return {
    input,
    status,
    error,
    messages: () => (localMessages().length > 0 ? [...messages(), ...localMessages()] : messages()),
    loading: () => status() !== "idle",
    setMessages: (next: UIMessage[]) => {
      messages.set(next);
      localMessages.set([]);
    },
    send,
    submit,
    stop: () => {
      if (streamId) void api.cancelAiStream(streamId);
    },
  };
}

/** 一个会话的历史消息：先取最近一页，向上按页加载更早的。 */
export function createMessagePagination() {
  const older = signal<UIMessage[]>([]);
  const hasMore = signal(false);
  const loadingMore = signal(false);
  let offset = 0;
  let active: string | undefined;

  const loadInitial = async (sessionId: string): Promise<UIMessage[]> => {
    active = sessionId;
    older.set([]);
    hasMore.set(false);
    offset = 0;
    const first = await api.listChatMessages(sessionId, PAGE_SIZE, 0);
    if (active !== sessionId) return [];
    // 核心按时间升序返回；最近一页从末尾取。
    const start = Math.max(0, (first.total || 0) - PAGE_SIZE);
    const latest = start > 0 ? (await api.listChatMessages(sessionId, PAGE_SIZE, start)).messages || [] : first.messages || [];
    if (active !== sessionId) return [];
    offset = start;
    hasMore.set(start > 0);
    return dbMessagesToUIMessages(latest);
  };
  const loadMore = async () => {
    const sessionId = active;
    if (!sessionId || loadingMore() || offset <= 0) return;
    loadingMore.set(true);
    try {
      const start = Math.max(0, offset - PAGE_SIZE);
      const data = await api.listChatMessages(sessionId, offset - start, start);
      if (active !== sessionId) return;
      offset = start;
      hasMore.set(start > 0);
      older.update((list) => [...dbMessagesToUIMessages(data.messages || []), ...list]);
    } finally {
      loadingMore.set(false);
    }
  };
  const reset = () => {
    older.set([]);
    hasMore.set(false);
    offset = 0;
    active = undefined;
  };
  return { older, hasMore, loadingMore, loadInitial, loadMore, reset };
}
