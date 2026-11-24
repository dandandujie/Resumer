import { signal, Text, View, windowSize } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { titleBar } from "nsh/desktop";
import { t } from "nsh/i18n";
import * as api from "../../lib/api";
import { navigate } from "../../lib/router";
import { useEditorStore } from "../../stores/editor-store";
import { useResumeStore } from "../../stores/resume-store";
import { useSettingsStore } from "../../stores/settings-store";
import { useUIStore } from "../../stores/ui-store";
import { useUnsavedStore } from "../../stores/unsaved-store";
import { Button } from "../../ui/Button";
import { Switch } from "../../ui/Controls";
import { Input } from "../../ui/Field";
import { Icon, type IconName } from "../../ui/Icon";
import { Menu } from "../../ui/Overlay";
import { toast } from "../../ui/Toast";

type Modal = Parameters<ReturnType<typeof useUIStore.getState>["openModal"]>[0];
const tt = (key: string) => t(`editor.toolbar.${key}`);
/** 窗口宽度达到它时，“更多”菜单不再分组。 */
const WIDE_WINDOW = 1280;

/** 把撤销/重做栈里取出的快照应用到当前简历。 */
export function applyHistory(direction: "undo" | "redo") {
  const editor = useEditorStore.getState();
  const resume = useResumeStore.getState();
  const snapshot = direction === "undo" ? editor.undo(resume.sections) : editor.redo(resume.sections);
  if (!snapshot) return;
  resume.reorderSections(snapshot.sections);
  if (snapshot.themeConfig) resume.updateThemeConfig(snapshot.themeConfig);
  if (snapshot.template) useResumeStore.getState().setTemplate(snapshot.template);
}

export async function saveDraft() {
  try {
    await useResumeStore.getState().flushPendingSave();
    toast.success(tt("savedLocally"));
  } catch {
    toast.error(tt("saveFailed"));
  }
}

// 各类工具按钮的左右留白与图标间距（原界面里由按钮尺寸与 has-[>svg] 变体共同决定）。
const TOOL_SPACING = { action: "gap-2 px-2.5", history: "gap-2 px-2", menu: "gap-1 px-2.5", settings: "gap-3 px-2" };

function ToolbarButton(props: { icon: IconName; label: string; kind?: keyof typeof TOOL_SPACING; primary?: boolean; disabled?: boolean; trailingIcon?: IconName; onPress?: () => void }) {
  return (
    <Button variant={props.primary ? "primary" : "ghost"} size="sm" icon={props.icon} trailingIcon={props.trailingIcon} disabled={props.disabled} class={TOOL_SPACING[props.kind ?? "action"]} onPress={props.onPress}>
      {props.label}
    </Button>
  );
}

/** 自动保存开关：编辑器与原文档编辑的顶栏共用。 */
export function AutoSaveToggle() {
  const settings = () => useSettingsStore();
  return (
    <View class="flex-row items-center gap-2 px-2 py-1">
      <Switch checked={settings().autoSave} label={tt("autoSave")} disabled={!settings()._hydrated} onChange={(enabled) => useSettingsStore.getState().setAutoSave(enabled)} />
      <Text class="text-xs text-app-text-secondary">{tt("autoSave")}</Text>
    </View>
  );
}

/** 编辑器顶栏：返回、标题重命名、保存状态，以及保存/导入/导出/历史、撤销重做与各项工具入口。 */
export function Toolbar() {
  const resume = () => useResumeStore();
  const editor = () => useEditorStore();
  const editingTitle = signal(false);
  const titleDraft = signal("");
  const title = () => resume().currentResume?.title || "";
  const commitTitle = () => {
    const value = titleDraft().trim();
    if (editingTitle() && value && value !== title()) useResumeStore.getState().setTitle(value);
    editingTitle.set(false);
  };
  /** 需要已保存内容的操作：先落盘；手动保存模式下有草稿时先询问。 */
  const withSavedDraft = async (action: () => void | Promise<void>) => {
    try {
      if (!useSettingsStore.getState().autoSave && useResumeStore.getState().isDirty) {
        useUnsavedStore.getState().ask(async () => void (await action()), "required", "resume");
        return;
      }
      await useResumeStore.getState().flushPendingSave();
      await action();
    } catch {
      toast.error(tt("saveFailed"));
    }
  };
  const open = (modal: Modal) => () => void withSavedDraft(() => useUIStore.getState().openModal(modal));
  const duplicate = () =>
    withSavedDraft(async () => {
      const current = useResumeStore.getState().currentResume;
      if (current) navigate({ name: "editor", id: await api.duplicateResume(current.id) });
    });
  const status = () => (resume().isSaving ? tt("saving") : resume().isDirty ? tt("unsaved") : tt("savedLocally"));

  return (
    <View desktop={{ windowDrag: true }} class="min-h-14 shrink-0 gap-1.5 border-b border-app-border bg-app-sidebar py-2 pr-3" style={{ paddingLeft: Math.max(80, titleBar().left + 12) }}>
      <View class="min-w-0 flex-row items-center gap-2">
        <Button testID="editor-back" variant="ghost" size="icon-sm" icon="arrowLeft" label={tt("back")} disabled={resume().isSaving} onPress={() => navigate({ name: "dashboard" })} />
        <If
          when={editingTitle()}
          else={
            <BaseButton
              testID="editor-title"
              accessibilityLabel={tt("rename")}
              onPress={() => {
                titleDraft.set(title());
                editingTitle.set(true);
              }}
              class="group min-w-0 flex-row items-center gap-1 rounded px-1 py-0.5 hover:bg-app-hover"
            >
              <Text class="max-w-48 truncate text-sm font-semibold text-app-text">{title()}</Text>
              <View class="opacity-0 transition-opacity group-hover:opacity-100">
                <Icon name="penLine" size={12} color="app-text-muted" />
              </View>
            </BaseButton>
          }
        >
          <Input
            class="w-48"
            autoFocus
            label={tt("rename")}
            value={titleDraft()}
            onChange={titleDraft.set}
            onSubmit={commitTitle}
            onBlur={commitTitle}
            onKeyPress={(key) => key === "Escape" && editingTitle.set(false)}
          />
        </If>
        <Text testID="save-status" class="ml-auto text-xs text-app-text-muted">{status()}</Text>
      </View>

      <View class="min-w-0 flex-row flex-wrap items-center gap-1">
        <View class="mr-1 flex-row flex-wrap items-center gap-0.5 rounded-lg border border-app-border bg-app-control p-0.5">
          <AutoSaveToggle />
          <View class="mx-1 h-4 w-px bg-app-border" />
          <ToolbarButton icon="save" label={tt("save")} primary={resume().isDirty} disabled={!resume().currentResume || resume().isSaving} onPress={() => void saveDraft()} />
          <ToolbarButton icon="upload" label={tt("import")} disabled={resume().isSaving} onPress={open("import")} />
          <ToolbarButton icon="download" label={tt("exportPdf")} disabled={resume().isSaving} onPress={open("export")} />
          <ToolbarButton icon="history" label={tt("history")} onPress={() => useUIStore.getState().openModal("version-history")} />
        </View>

        <ToolbarButton kind="history" icon="undo2" label={tt("undo")} disabled={editor().undoStack.length === 0} onPress={() => applyHistory("undo")} />
        <ToolbarButton kind="history" icon="redo2" label={tt("redo")} disabled={editor().redoStack.length === 0} onPress={() => applyHistory("redo")} />
        <View class="mx-1 h-5 w-px bg-app-border" />
        <ToolbarButton icon="fileSearch" label={tt("jdAnalysis")} onPress={open("jd-analysis")} />
        <Menu
          wideIcons
          items={[
            { label: tt("grammarCheck"), icon: "spellCheck", onSelect: open("grammar-check") },
            { label: tt("translate"), icon: "languages", onSelect: open("translate") },
            { label: tt("coverLetter"), icon: "penLine", onSelect: open("cover-letter") },
          ]}
          trigger={<ToolbarButton kind="menu" icon="sparkles" label="检查与完善" trailingIcon="chevronDown" />}
        />
        <Menu
          wideIcons
          items={[
            { label: tt("journal"), icon: "bookOpenCheck", onSelect: open("journal") },
            { label: tt("interview"), icon: "messagesSquare", onSelect: open("interview") },
            { label: tt("duplicate"), icon: "copy", separated: windowSize().width < WIDE_WINDOW, onSelect: () => void duplicate() },
          ]}
          trigger={<ToolbarButton kind="menu" icon="ellipsis" label={tt("more")} />}
        />
        <ToolbarButton kind="settings" icon="settings" label={tt("settings")} onPress={() => useUIStore.getState().openModal("settings")} />
      </View>
    </View>
  );
}
