import { colorScheme, effect, signal, Text, token, View, WebView, type WebViewRef } from "nsh";
import { t } from "nsh/i18n";
import { zh } from "../../lib/locale";
import { A4_HEIGHT, MAX_ZOOM, MIN_ZOOM, type PreviewColors, type PreviewCommand, type PreviewEvent, previewShell } from "../../lib/paper/preview-shell";
import { renderPaper } from "../../lib/paper/render";
import { paperFontFeeder } from "../../lib/paper-fonts";
import { resolveTheme } from "../../lib/theme-config";
import { useEditorStore } from "../../stores/editor-store";
import { logError } from "../../stores/error-log-store";
import { useResumeStore } from "../../stores/resume-store";
import type { Resume, ThemeConfig } from "../../types/resume";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { toast } from "../../ui/Toast";

const ZOOM_STEP = 10;
/** 智能排版在这个正文字号范围（px）内寻找能排进一页的最大字号。 */
const FIT_MIN_FONT_SIZE = 12;
const FIT_MAX_FONT_SIZE = 16;
const FIT_TOLERANCE = 0.1;

const colors = (): PreviewColors => ({
  surfaceMuted: token("app-surface-muted"),
  border: token("app-border"),
  textMuted: token("app-text-muted"),
  accent: token("app-accent"),
  accentSoft: token("app-accent-soft"),
});

/** 纸张预览：同一份纸面 HTML 显示在 WebView 里，点选、拖动排序与编辑高亮经消息往返。 */
export function PreviewPanel() {
  let view: WebViewRef | undefined;
  const ready = signal(false);
  const zoom = signal(100);
  const metrics = signal<{ pageCount: number; overflow: string[] } | null>(null);
  const fitting = signal(false);
  const measures = new Map<number, (height: number) => void>();
  let measureId = 0;
  // 宿主页面只加载一次：之后的更新都走消息，纸张不重载、滚动位置不丢。
  const shell = previewShell(colors());

  // 连续快速发送时 WebView 会丢消息：一次只发一批，等预览页确认后再发下一批；
  // 等待期间同一类消息只保留最新的一条（测量请求各自保留）。
  const queue = new Map<string, PreviewCommand>();
  let awaitingAck = false;
  const flush = () => {
    if (awaitingAck || queue.size === 0) return;
    awaitingAck = true;
    // 字体文件很大（一份可达十几 MB）：排在其它消息之后，每份单独成一批。
    const entries = [...queue.entries()];
    const light = entries.filter(([, command]) => command.type !== "font");
    const batch = light.length > 0 ? light : entries.slice(0, 1);
    view?.postMessage(JSON.stringify(batch.map(([, command]) => command)));
    for (const [key] of batch) queue.delete(key);
  };
  const keyOf = (command: PreviewCommand) =>
    command.type === "measure" ? `measure:${command.id}` : command.type === "font" ? `font:${command.font.family}:${command.font.weight}` : command.type;
  const send = (command: PreviewCommand) => {
    queue.set(keyOf(command), command);
    flush();
  };
  const fontFailed = (reason: unknown) => logError(zh() ? "简历字体加载失败" : "Resume font failed to load", String((reason as Error)?.message || reason));
  const feedFonts = paperFontFeeder((font) => send({ type: "font", font }));
  const liveResume = (): Resume | null => {
    const resume = useResumeStore().currentResume;
    return resume ? { ...resume, sections: useResumeStore().sections } : null;
  };

  effect(() => {
    const resume = liveResume();
    if (!ready() || !resume) return;
    send({ type: "render", html: renderPaper(resume, { interactive: true }) });
    void feedFonts(resume).catch(fontFailed);
  });
  effect(() => {
    const editor = useEditorStore();
    if (!ready()) return;
    send({ type: "state", selected: editor.selectedSectionId, activeItem: editor.activeItem, activeField: editor.activeField, themeEditing: editor.showThemeEditor });
  });
  effect(() => {
    colorScheme();
    if (ready()) send({ type: "colors", colors: colors() });
  });

  const reorder = (from: string, to: string) => {
    const { sections, reorderSections } = useResumeStore.getState();
    const oldIndex = sections.findIndex((s) => s.id === from);
    const newIndex = sections.findIndex((s) => s.id === to);
    if (oldIndex < 0 || newIndex < 0) return;
    const next = [...sections];
    const [moved] = next.splice(oldIndex, 1);
    next.splice(newIndex, 0, moved);
    useEditorStore.getState().pushSnapshot(sections);
    reorderSections(next.map((s, sortOrder) => ({ ...s, sortOrder })));
  };

  const onMessage = (event: PreviewEvent) => {
    const editor = useEditorStore.getState();
    if (event.type === "ack") {
      awaitingAck = false;
      flush();
    } else if (event.type === "ready") ready.set(true);
    else if (event.type === "zoom") zoom.set(event.zoom);
    else if (event.type === "metrics") metrics.set({ pageCount: event.pageCount, overflow: event.overflow });
    else if (event.type === "select") editor.selectSection(event.sectionId);
    else if (event.type === "activeItem") editor.setActiveItem({ sectionId: event.sectionId, itemId: event.itemId });
    else if (event.type === "templatePart") useEditorStore.setState({ templatePart: event.part, mobileActiveTab: "edit" });
    else if (event.type === "move") reorder(event.from, event.to);
    else if (event.type === "measured") {
      measures.get(event.id)?.(event.height);
      measures.delete(event.id);
    } else if (event.type === "fontError") fontFailed(`${event.family}: ${event.message}`);
  };

  /** 这份主题下纸面内容的实际高度（px），由预览页离屏排版后回报。 */
  const measure = (resume: Resume, themeConfig: ThemeConfig) =>
    new Promise<number>((resolve) => {
      const id = ++measureId;
      measures.set(id, resolve);
      send({ type: "measure", id, html: renderPaper({ ...resume, themeConfig }) });
    });

  /** 在可接受的字号范围内，二分找出仍能排进一页的最大正文字号；最小字号也排不下时返回 null。 */
  const optimalFit = async (resume: Resume): Promise<ThemeConfig | null> => {
    const theme = resolveTheme(resume.themeConfig);
    const fits = async (fontSize: number) => (await measure(resume, { ...theme, fontSize })) <= A4_HEIGHT;
    if (await fits(FIT_MAX_FONT_SIZE)) return { ...theme, fontSize: FIT_MAX_FONT_SIZE };
    if (!(await fits(FIT_MIN_FONT_SIZE))) return null;
    let low = FIT_MIN_FONT_SIZE;
    let high = FIT_MAX_FONT_SIZE;
    while (high - low > FIT_TOLERANCE) {
      const middle = (low + high) / 2;
      if (await fits(middle)) low = middle;
      else high = middle;
    }
    return { ...theme, fontSize: low };
  };

  const smartFit = async () => {
    const resume = liveResume();
    if (!resume || !ready()) return;
    fitting.set(true);
    try {
      const optimal = await optimalFit(resume);
      if (!optimal) return logError(t("editor.toolbar.smartFitFailed"));
      // 先记下排版前的状态，这次智能排版可以撤销。
      useEditorStore.getState().pushSnapshot(useResumeStore.getState().sections);
      useResumeStore.getState().updateThemeConfig(optimal);
      toast.success(t("editor.toolbar.smartFitSuccess"));
    } catch (error) {
      logError(t("editor.toolbar.smartFitError"), String((error as Error)?.message || error));
    } finally {
      fitting.set(false);
    }
  };

  const setZoom = (next: number | null) => send({ type: "zoom", zoom: next });
  const overflow = () => metrics()?.overflow ?? [];
  const pages = () => metrics()?.pageCount ?? 1;

  return (
    <View class="min-w-0 flex-1 bg-app-surface-muted">
      <View class="shrink-0 flex-row flex-wrap items-center justify-between gap-2 border-b border-app-border bg-app-bg px-4 py-2">
        <View class="min-w-0 shrink">
          <Text class="text-[11px] leading-[19px] font-semibold tracking-[2px] text-app-text-muted uppercase">{t("editor.toolbar.preview")}</Text>
          <View class="mt-1 min-h-5 flex-row items-center gap-2">
            <If
              when={metrics()}
              else={
                <View class="flex-row items-center gap-1">
                  <Icon name="loaderCircle" size={12} color="app-text-muted" />
                  <Text class="text-[11px] text-app-text-muted">{zh() ? "正在预估页数" : "Estimating pages"}</Text>
                </View>
              }
            >
              <View class={`rounded-full px-2 py-0.5 ${pages() > 1 ? "bg-app-status-warning/15" : "bg-app-accent-soft/40"}`}>
                <Text class={`text-[11px] leading-4 font-medium ${pages() > 1 ? "text-app-status-warning" : "text-app-text"}`}>
                  {zh() ? `预估 ${pages()} 页` : `${pages()} page${pages() > 1 ? "s" : ""}`}
                </Text>
              </View>
              <If when={overflow().length > 0}>
                <View class="min-w-0 shrink flex-row items-center gap-1">
                  <Icon name="triangleAlert" size={12} color="app-status-warning" />
                  <Text class="shrink truncate text-[11px] text-app-status-warning">
                    {zh()
                      ? `超页风险：${overflow().slice(0, 2).join("、")}${overflow().length > 2 ? "等" : ""}`
                      : `Likely overflow: ${overflow().slice(0, 2).join(", ")}${overflow().length > 2 ? "…" : ""}`}
                  </Text>
                </View>
              </If>
            </If>
          </View>
        </View>
        <View class="flex-row items-center gap-2">
          <Button variant="ghost" size="sm" icon={fitting() ? "loaderCircle" : "sparkles"} label={t("editor.toolbar.smartFitTitle")} disabled={fitting()} onPress={() => void smartFit()}>
            {t("editor.toolbar.smartFit")}
          </Button>
          <View class="flex-row items-center gap-1 rounded-full bg-app-surface-muted p-0.5">
            <Button variant="ghost" size="icon-xs" icon="zoomOut" label={zh() ? "缩小预览" : "Zoom out"} disabled={zoom() <= MIN_ZOOM} onPress={() => setZoom(Math.max(MIN_ZOOM, zoom() - ZOOM_STEP))} />
            <Button variant="ghost" size="xs" label={zh() ? "适合页面宽度" : "Fit page width"} class="w-10 px-0" onPress={() => setZoom(null)}>
              {`${zoom()}%`}
            </Button>
            <Button variant="ghost" size="icon-xs" icon="zoomIn" label={zh() ? "放大预览" : "Zoom in"} disabled={zoom() >= MAX_ZOOM} onPress={() => setZoom(Math.min(MAX_ZOOM, zoom() + ZOOM_STEP))} />
          </View>
        </View>
      </View>
      <WebView
        ref={view}
        testID="resume-preview"
        html={shell}
        class="min-h-0 flex-1"
        onMessage={({ data }) => onMessage(JSON.parse(data) as PreviewEvent)}
        onError={({ message }) => logError(zh() ? "预览加载失败" : "Preview failed to load", message)}
      />
    </View>
  );
}
