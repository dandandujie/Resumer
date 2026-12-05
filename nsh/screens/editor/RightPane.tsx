import { type Point, Scroll, type ScrollRef, signal, Text, View, type ViewRef } from "nsh";
import { t } from "nsh/i18n";
import { zh } from "../../lib/locale";
import { AIChat } from "../ai/AIChat";
import { useEditorStore } from "../../stores/editor-store";
import { useResumeStore } from "../../stores/resume-store";
import type { ResumeSection, SectionContent } from "../../types/resume";
import { Button } from "../../ui/Button";
import { Tabs } from "../../ui/Controls";
import { Input } from "../../ui/Field";
import { Icon } from "../../ui/Icon";
import { Reveal, smoothScroll } from "../../ui/Motion";
import { PANE_SCROLLBAR } from "../../ui/Scrollbars";
import { FormatControls } from "./fields/FormatControls";
import { useFormatTarget } from "./fields/format-target";
import { FieldScopeContext } from "./fields/scope";
import { SECTION_EDITORS } from "./sections/Sections";
import { StylePane } from "./StylePane";

type Tab = "edit" | "style" | "ai";
/** 把卡片滚到可见处时与视口边缘保持的距离。 */
const REVEAL_MARGIN = 8;

/**
 * 编辑栏顶部常驻的文字格式栏（像 Word 的「开始」选项卡）：作用于当前获得焦点的正文字段。
 */
function TextFormatBar() {
  const target = () => useFormatTarget().target;
  return (
    <View accessibilityLabel={t("editor.selectionFormat.barLabel")} class="min-h-11 shrink-0 flex-row flex-wrap items-center gap-2 border-b border-app-border bg-app-surface px-3 py-1.5">
      <FormatControls target={target()} />
      <If when={!target()}>
        <Text class="min-w-0 shrink truncate text-[11px] text-app-text-muted">{t("editor.selectionFormat.barHintShort")}</Text>
      </If>
    </View>
  );
}

/** 一个模块的编辑区：标题行（重命名、AI 润色、显示/隐藏、删除）与该类型的字段。 */
function SectionEditor(props: { section: ResumeSection; onUpdate: (content: Partial<SectionContent>) => void; onRemove: () => void; onReveal: (node: ViewRef) => void }) {
  const renaming = signal(false);
  const renameValue = signal("");
  const renamable = () => props.section.type !== "personal_info";
  const commitRename = () => {
    const trimmed = renameValue().trim();
    if (trimmed && trimmed !== props.section.title) useResumeStore.getState().updateSectionTitle(props.section.id, trimmed);
    renaming.set(false);
  };
  const polish = () => {
    // 交给助手页签，并带上一条润色指令
    useEditorStore.getState().setRightPaneTab("ai");
    useEditorStore.getState().setPendingAiMessage({ text: `请帮我润色「${props.section.title}」这个模块的内容` });
  };
  // 这块编辑区按模块重建，模块类型在它的生命周期内不变。
  const Fields = SECTION_EDITORS[props.section.type];
  const valid = () => props.section.content && typeof props.section.content === "object";
  return (
    <View class="min-w-0" style={{ opacity: props.section.visible ? 1 : 0.5 }}>
      <View class="flex-row flex-wrap items-center justify-between gap-2 border-b border-app-border pb-3">
        <If
          when={renaming()}
          else={
            // 双击标题重命名（个人信息除外）。
            <View
              onPress={({ clickCount }) => {
                if (!renamable() || clickCount < 2) return;
                renameValue.set(props.section.title);
                renaming.set(true);
              }}
              class={renamable() ? "rounded px-1 hover:bg-app-hover" : "px-1"}
            >
              <Text class="text-sm font-semibold text-app-text-secondary">{props.section.title}</Text>
            </View>
          }
        >
          <Input class="w-32" autoFocus selectAll label={t("editor.sidebar.rename")} value={renameValue()} onChange={renameValue.set} onSubmit={commitRename} onBlur={commitRename} />
        </If>
        <View class="flex-row items-center gap-1">
          <Button variant="ghost" size="icon-xs" icon="sparkles" label={t("editor.aiPolish")} class="size-7" onPress={polish} />
          <Button
            variant="ghost"
            size="icon-xs"
            icon={props.section.visible ? "eye" : "eyeOff"}
            label={props.section.visible ? t("editor.sidebar.hide") : t("editor.sidebar.show")}
            class="size-7"
            onPress={() => useResumeStore.getState().toggleSectionVisibility(props.section.id)}
          />
          <If when={renamable()}>
            <Button variant="ghost" size="icon-xs" icon="x" label={t("editor.sidebar.remove", { title: props.section.title })} class="size-7" onPress={props.onRemove} />
          </If>
        </View>
      </View>
      <View class="py-4">
        <If when={valid()} else={<Text class="text-sm text-destructive">{t("editor.invalidSectionContent")}</Text>}>
          <If when={Fields} else={<Text class="text-sm text-app-text-muted">{`Unknown section type: ${props.section.type}`}</Text>}>
            <FieldScopeContext.Provider value={{ sectionId: props.section.id, itemId: null }}>
              <Fields section={props.section} onUpdate={props.onUpdate} onReveal={props.onReveal} />
            </FieldScopeContext.Provider>
          </If>
        </If>
      </View>
    </View>
  );
}

/** 「编辑」页签：格式栏加当前模块的编辑区。 */
function EditorCanvas(props: { sections: ResumeSection[]; onUpdateSection: (id: string, content: Partial<SectionContent>) => void; onRemoveSection: (id: string) => void }) {
  let scroll: ScrollRef | undefined;
  let offset: Point = { x: 0, y: 0 };
  let viewport = 0;
  const shown = () => props.sections.find((section) => section.id === useEditorStore().selectedSectionId) || props.sections[0];
  /** 卡片不在视口内时滚到刚好可见。 */
  const reveal = async (node: ViewRef) => {
    const [card, frame] = await Promise.all([node.measure(), scroll?.measure()]);
    if (!card || !frame) return;
    const top = card.pagePosition.y - frame.pagePosition.y + offset.y;
    const bottom = top + card.bounds.size.height;
    if (top < offset.y) scroll?.scrollTo({ y: Math.max(0, top - REVEAL_MARGIN), animated: smoothScroll() });
    else if (bottom > offset.y + viewport) scroll?.scrollTo({ y: bottom - viewport + REVEAL_MARGIN, animated: smoothScroll() });
  };
  return (
    <View class="min-h-0 min-w-0 flex-1 bg-app-bg">
      <TextFormatBar />
      <Scroll
        ref={scroll}
        scrollbar={PANE_SCROLLBAR}
        class="min-h-0 flex-1"
        onScroll={(event) => {
          offset = event.offset;
          viewport = event.size.height;
        }}
        onLayout={({ bounds }) => (viewport = bounds.size.height)}
      >
        <View class="mx-auto w-full max-w-3xl px-4 py-5">
          <If
            when={shown()}
            else={
              <View class="h-32 items-center justify-center rounded-xl border border-dashed border-app-border">
                <Text class="text-sm text-app-text-muted">请选择或添加一个模块</Text>
              </View>
            }
          >
            {(section) => (
              // 换模块时整块重建，字段的编辑状态不串到别的模块。
              <Each of={[section().id]}>
                {() => (
                  <SectionEditor
                    section={section()}
                    onUpdate={(content) => props.onUpdateSection(section().id, content)}
                    onRemove={() => props.onRemoveSection(section().id)}
                    onReveal={(node) => void reveal(node)}
                  />
                )}
              </Each>
            )}
          </If>
        </View>
      </Scroll>
    </View>
  );
}

/** 右栏：编辑 / 排版 / AI 助手三个页签。 */
export function RightPane(props: {
  resumeId: string;
  sections: ResumeSection[];
  onUpdateSection: (id: string, content: Partial<SectionContent>) => void;
  onRemoveSection: (id: string) => void;
}) {
  const tab = (): Tab => (useEditorStore().showThemeEditor ? "style" : useEditorStore().rightPaneTab);
  const change = (next: Tab) => {
    useEditorStore.setState({ showThemeEditor: next === "style" });
    if (next !== "style") useEditorStore.getState().setRightPaneTab(next);
  };
  return (
    <View class="w-[38%] max-w-[520px] min-w-[340px] shrink-0 gap-2 overflow-hidden border-l border-app-border bg-app-surface">
      <View class="shrink-0 border-b border-app-border bg-app-sidebar px-3 py-2">
        <Tabs
          label={zh() ? "编辑栏页签" : "Editor tabs"}
          value={tab()}
          options={[
            { value: "edit", label: t("editor.edit"), icon: "pencil" },
            { value: "style", label: t("editor.toolbar.theme"), icon: "palette" },
            { value: "ai", label: t("ai.panelTitle"), icon: "sparkles" },
          ]}
          onChange={change}
        />
      </View>
      <If when={tab() === "edit"}>
        <Reveal class="min-h-0 flex-1">
          <EditorCanvas sections={props.sections} onUpdateSection={props.onUpdateSection} onRemoveSection={props.onRemoveSection} />
        </Reveal>
      </If>
      <If when={tab() === "style"}>
        <Reveal class="min-h-0 flex-1">
          <StylePane />
        </Reveal>
      </If>
      <If when={tab() === "ai"}>
        <Reveal class="min-h-0 flex-1">
          <AIChat resumeId={props.resumeId} />
        </Reveal>
      </If>
    </View>
  );
}
