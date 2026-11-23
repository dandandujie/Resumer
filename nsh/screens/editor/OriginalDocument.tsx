import { cleanup, colorScheme, effect, keymap, signal, Text, token, View, WebView, type WebViewRef } from "nsh";
import { titleBar } from "nsh/desktop";
import { t } from "nsh/i18n";
import * as api from "../../lib/api";
import { DOCX_ASSETS, DOCX_PAGE } from "../../lib/docx-assets";
import { base64ToBytes, bytesToBase64, DOCX_STRING_KEYS, type DocxColors, type DocxCommand, type DocxEvent, type DocxStrings } from "../../lib/docx-bridge";
import { DocumentSaveSession, type DocumentSaveState } from "../../lib/document-save-session";
import { zh } from "../../lib/locale";
import { navigate } from "../../lib/router";
import { useSettingsStore } from "../../stores/settings-store";
import { useUIStore } from "../../stores/ui-store";
import { originalDocuments, useUnsavedStore } from "../../stores/unsaved-store";
import type { Resume } from "../../types/resume";
import { Button } from "../../ui/Button";
import { toast } from "../../ui/Toast";
import { AutoSaveToggle } from "./Toolbar";

export type DocumentState = DocumentSaveState | "loading" | "load-error";
export interface OriginalDocumentHandle {
  save: () => Promise<void>;
  /** 当前字节：未修改时返回原字节，避免仅打开文件就触发重新序列化。 */
  bytes: () => Promise<number[]>;
  discard: () => Promise<void>;
  isDirty: () => boolean;
}

const td = (key: string) => t(`originalDocument.${key}`);
const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));
/**
 * 编辑页挂在一个 https 源下。不给源时页面处在不透明源（about:blank），不是安全上下文、没有 crypto.subtle，
 * 编辑引擎的脚本在加载阶段就失败。这个地址不会被请求。
 */
const PAGE_ORIGIN = "https://docx.resumer.invalid/";
let pageHtml: Promise<string> | undefined;
const loadPage = () => (pageHtml ??= fetch(DOCX_PAGE).then((response) => response.text()));

const colors = (): DocxColors => ({
  bg: token("app-bg"),
  surface: token("app-surface"),
  hover: token("app-hover"),
  border: token("app-border"),
  text: token("app-text"),
  textMuted: token("app-text-muted"),
  control: token("app-control"),
  accent: token("app-accent"),
});

/**
 * 原文档（DOCX）画布：编辑器本体是一张装在 WebView 里的网页（web/docx-editor），这里负责读写文档、
 * 自动保存与出错状态。每份文档（或每个历史版本）新建一个。
 */
export function OriginalDocumentCanvas(props: {
  resumeId: string;
  versionId?: string;
  readOnly?: boolean;
  onState?: (state: DocumentState, error?: string) => void;
  /** 在编辑页里按了保存快捷键。 */
  onSaveRequest?: () => void;
  handle?: (handle: OriginalDocumentHandle) => void;
}) {
  let view: WebViewRef | undefined;
  const page = signal("");
  const error = signal("");
  let disposed = false;
  let session: DocumentSaveSession | null = null;
  let committed: number[] = [];
  /** 编辑页已把文档排好，可以取字节。 */
  let opened = false;

  // 连续快速发送时 WebView 会丢消息：一次只发一批，等编辑页确认后再发下一批。
  const queue: DocxCommand[] = [];
  let pageReady = false;
  let awaitingAck = false;
  const flush = () => {
    if (!pageReady || awaitingAck || queue.length === 0) return;
    awaitingAck = true;
    view?.postMessage(JSON.stringify(queue.splice(0)));
  };
  const send = (command: DocxCommand) => {
    queue.push(command);
    flush();
  };

  const serializing = new Map<number, { resolve: (bytes: number[]) => void; reject: (cause: Error) => void }>();
  let requestId = 0;
  const serialize = () =>
    new Promise<number[]>((resolve, reject) => {
      if (!opened) return reject(new Error(td("loading")));
      const id = ++requestId;
      serializing.set(id, { resolve, reject });
      send({ type: "serialize", id });
    });
  const report = (state: DocumentState, cause?: unknown) => {
    if (disposed) return;
    error.set(cause ? message(cause) : "");
    props.onState?.(state, cause ? message(cause) : undefined);
  };
  const sendAsset = (id: number, name: string) => {
    const url = DOCX_ASSETS[name];
    if (!url) return send({ type: "asset", id, data: null });
    fetch(url)
      .then((response) => response.bytes())
      .then(
        (bytes) => send({ type: "asset", id, data: bytesToBase64(bytes) }),
        () => send({ type: "asset", id, data: null }),
      );
  };

  report("loading");
  Promise.all([loadPage(), api.getOriginalDocx(props.resumeId, props.versionId)]).then(
    ([html, data]) => {
      if (disposed) return;
      committed = data.bytes;
      session = new DocumentSaveSession(
        data.revision,
        serialize,
        async (revision, bytes) => {
          const next = await api.saveOriginalDocx(props.resumeId, revision, bytes);
          committed = bytes;
          return next;
        },
        report,
        () => useSettingsStore.getState().autoSave && !useUnsavedStore.getState().request,
      );
      send({
        type: "open",
        document: bytesToBase64(Uint8Array.from(data.bytes)),
        readOnly: !!props.readOnly,
        locale: zh() ? "zh" : "en",
        strings: Object.fromEntries(DOCX_STRING_KEYS.map((key) => [key, td(key)])) as DocxStrings,
        colors: colors(),
        dark: colorScheme() === "dark",
      });
      page.set(html);
    },
    (cause) => report("load-error", cause),
  );

  const onMessage = (event: DocxEvent) => {
    if (event.type === "ready") {
      pageReady = true;
      flush();
    } else if (event.type === "ack") {
      awaitingAck = false;
      flush();
    } else if (event.type === "opened") {
      opened = true;
      report("saved");
    } else if (event.type === "changed") {
      if (!props.readOnly) session?.changed();
    } else if (event.type === "serialized") {
      const request = serializing.get(event.id);
      serializing.delete(event.id);
      if (event.data !== undefined) request?.resolve(Array.from(base64ToBytes(event.data)));
      else request?.reject(new Error(event.error || td("error")));
    } else if (event.type === "asset") sendAsset(event.id, event.name);
    else if (event.type === "error") {
      // 文档还没打开就出错，等同于打开失败；之后的是编辑中的错误。提示类的只显示文字。
      if (event.engine) report(opened ? "error" : "load-error", event.message);
      else error.set(event.message);
    } else if (event.type === "toast") toast[event.kind](event.message);
    else if (event.type === "save") props.onSaveRequest?.();
  };

  effect(() => {
    const dark = colorScheme() === "dark";
    if (opened) send({ type: "colors", colors: colors(), dark });
  });
  const stopSettings = useSettingsStore.subscribe((state, previous) => state.autoSave !== previous.autoSave && session?.scheduleAutoSave());
  const stopGuard = useUnsavedStore.subscribe((state, previous) => state.request !== previous.request && session?.scheduleAutoSave());

  props.handle?.({
    isDirty: () => session?.dirty ?? false,
    discard: async () => {
      await session?.discard();
    },
    save: async () => {
      // 编辑引擎延迟提交输入；显式保存先让它交出当前字节，避免把最后一次输入误判为未修改。
      await serialize();
      await session?.flush();
    },
    bytes: async () => {
      const bytes = await serialize();
      return session?.dirty ? bytes : committed;
    },
  });
  // 离开时编辑页随之销毁，取不到字节：未保存的修改由离开前的确认（unsaved-store）负责保存或放弃。
  cleanup(() => {
    disposed = true;
    stopSettings();
    stopGuard();
    for (const request of serializing.values()) request.reject(new Error(td("loading")));
  });

  return (
    <View class="min-h-0 flex-1">
      <If when={error()}>
        <View class="shrink-0 bg-app-status-danger/10 px-4 py-2">
          <Text role="alert" class="text-sm text-app-status-danger">
            {error()}
          </Text>
        </View>
      </If>
      <If when={page()}>
        <WebView
          ref={view}
          testID="original-document"
          html={page()}
          baseUrl={PAGE_ORIGIN}
          class="min-h-0 flex-1"
          onMessage={({ data }) => onMessage(JSON.parse(data) as DocxEvent)}
          onError={({ message: reason }) => report("load-error", reason)}
        />
      </If>
    </View>
  );
}

/** 原文档编辑：保留导入的 DOCX 原样排版，直接在文档里改。顶栏只有保存、历史、投递记录与导出。 */
export function OriginalDocumentEditor(props: { resume: Resume; readOnly?: boolean; generation: number }) {
  const resume = props.resume;
  const state = signal<DocumentState>("loading");
  const busy = signal(false);
  /** 重新打开（打开失败后重试）时递增，与恢复历史版本后的 generation 一起决定画布是否重建。 */
  const retry = signal(0);
  let editor: OriginalDocumentHandle | null = null;
  const unsettled = () => ["dirty", "error", "saving"].includes(state());

  /** 先保存，再执行 action；失败时提示，不执行。 */
  const act = async (action?: () => void | Promise<void>) => {
    if (!editor) return;
    busy.set(true);
    try {
      await editor.save();
      await action?.();
    } catch (cause) {
      toast.error(message(cause) || td("error"));
    } finally {
      busy.set(false);
    }
  };
  /** 需要已保存内容的操作：手动保存模式下有未保存修改时先询问。 */
  const prepared = (action: () => void | Promise<void>) => {
    if (!useSettingsStore.getState().autoSave && ["dirty", "error"].includes(state())) useUnsavedStore.getState().ask(action, "required", "resume");
    else void act(action);
  };
  const rescue = async () => {
    busy.set(true);
    try {
      if (editor) await api.saveDocxCopy(`${resume.title}.docx`, await editor.bytes());
    } catch (cause) {
      toast.error(message(cause));
    } finally {
      busy.set(false);
    }
  };

  originalDocuments.set(resume.id, {
    dirty: () => !!editor?.isDirty() || unsettled(),
    save: async () => {
      await editor?.save();
    },
    discard: () => editor?.discard(),
  });
  cleanup(() => void originalDocuments.delete(resume.id));
  keymap.bind({ "mod+s": () => void act() });

  const disabled = () => busy() || state() === "loading" || state() === "load-error";
  const openModal = useUIStore.getState().openModal;

  return (
    <View class="min-h-0 min-w-0 flex-1 bg-app-bg">
      <View desktop={{ windowDrag: true }} class="min-h-16 shrink-0 flex-row items-center gap-3 border-b border-app-border pr-4" style={{ paddingLeft: Math.max(80, titleBar().left + 12) }}>
        <Button variant="ghost" size="icon-sm" icon="arrowLeft" label={td("back")} class="size-9" disabled={busy()} onPress={() => navigate({ name: "dashboard" })} />
        <View class="min-w-0 flex-1">
          <Text class="truncate text-sm font-semibold text-app-text">{resume.title}</Text>
          <Text testID="document-state" class="mt-0.5 text-xs text-app-text-muted">{`${td("mode")} · ${td(state())}`}</Text>
        </View>
        <If when={!props.readOnly}>
          <Button variant="ghost" size="sm" disabled={disabled()} onPress={() => prepared(() => openModal("journal"))}>
            {td("journal")}
          </Button>
          <Button variant="ghost" size="sm" icon="history" disabled={disabled()} onPress={() => prepared(() => openModal("version-history"))}>
            {td("history")}
          </Button>
          <AutoSaveToggle />
          <Button testID="document-save" variant="outline" size="sm" icon="save" disabled={disabled()} onPress={() => void act()}>
            {td("save")}
          </Button>
        </If>
        <If when={state() === "error"}>
          <Button variant="outline" size="sm" disabled={busy()} onPress={() => void rescue()}>
            {td("rescueCopy")}
          </Button>
        </If>
        <If when={state() === "load-error"}>
          <Button size="sm" onPress={() => retry.update((value) => value + 1)}>
            {td("retry")}
          </Button>
        </If>
        <Button
          size="sm"
          icon={busy() ? "loaderCircle" : "download"}
          disabled={disabled()}
          onPress={() =>
            prepared(async () => {
              const path = await api.exportOriginalDocx(resume.id);
              if (path) await api.createResumeVersion(resume.id, "export", "DOCX");
            })
          }
        >
          DOCX
        </Button>
      </View>
      <Each of={[`${props.generation}:${retry()}`]}>
        {() => (
          <OriginalDocumentCanvas
            resumeId={resume.id}
            readOnly={props.readOnly}
            onState={(next) => state.set(next)}
            onSaveRequest={() => void act()}
            handle={(handle) => (editor = handle)}
          />
        )}
      </Each>
    </View>
  );
}
