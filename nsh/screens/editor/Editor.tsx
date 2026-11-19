import { cleanup, keymap, signal, Text, View } from "nsh";
import * as api from "../../lib/api";
import { pendingFeature } from "../../lib/pending";
import { useEditorStore } from "../../stores/editor-store";
import { logError } from "../../stores/error-log-store";
import { useJournalStore } from "../../stores/journal-store";
import { useResumeStore } from "../../stores/resume-store";
import { useSettingsStore } from "../../stores/settings-store";
import { useUIStore } from "../../stores/ui-store";
import type { ResumeSection, SectionContent } from "../../types/resume";
import { Skeleton } from "../../ui/Overlay";
import { CoverLetterDialog } from "./dialogs/CoverLetterDialog";
import { FreeInterviewDialog } from "./dialogs/FreeInterviewDialog";
import { GrammarCheckDialog } from "./dialogs/GrammarCheckDialog";
import { ImportDialog } from "./dialogs/ImportDialog";
import { JdAnalysisDialog } from "./dialogs/JdAnalysisDialog";
import { JournalDialog } from "./dialogs/JournalDialog";
import { PracticeDialog } from "./dialogs/PracticeDialog";
import { TranslateDialog } from "./dialogs/TranslateDialog";
import { VersionHistoryDialog } from "./dialogs/VersionHistoryDialog";
import { ExportDialog } from "./ExportDialog";
import { useFormatTarget } from "./fields/format-target";
import { PreviewPanel } from "./PreviewPanel";
import { RightPane } from "./RightPane";
import { Sidebar } from "./Sidebar";
import { applyHistory, Toolbar } from "./Toolbar";
import { WorkspaceContext } from "./WorkspaceContext";

/** 入口已在工具栏、对话框本身尚未移植的功能。 */
const PENDING_MODALS: Record<string, string> = {
  settings: "设置",
};

/** 简历编辑器：左栏模块、中间纸张预览、右栏编辑。每次打开一份简历都会新建一个。 */
export function Editor(props: { id: string }) {
  const id = props.id;
  const store = () => useResumeStore();
  const resume = () => (store().currentResume?.id === id ? store().currentResume : null);
  const modal = () => useUIStore().activeModal;
  const closeModal = () => useUIStore.getState().closeModal();
  let loadRequest = 0;

  const load = async () => {
    const request = ++loadRequest;
    try {
      const data = await api.getResume(id);
      if (request !== loadRequest || !data) return;
      useResumeStore.getState().setResume({ ...data, sections: data.sections || [], themeConfig: data.themeConfig || {} });
      // 从别的页面带过来、要求进入编辑器后打开的对话框。
      const pending = useEditorStore.getState().pendingModal;
      if (pending) {
        useUIStore.getState().openModal(pending);
        useEditorStore.getState().setPendingModal(null);
      }
    } catch (error) {
      logError("加载失败", `简历加载失败，请返回后重试。${String((error as Error)?.message || error)}`);
    }
  };
  void load();
  void useSettingsStore.getState().hydrate();
  // 投递记录里的 AI 动作依赖这份简历的投递上下文；提前把数据拉好。
  void useJournalStore.getState().hydrate();
  cleanup(() => {
    loadRequest++;
    useResumeStore.getState().reset();
    useEditorStore.getState().reset();
  });

  /** 修改前先记下当前模块，供撤销。 */
  const snapshot = () => useEditorStore.getState().pushSnapshot(useResumeStore.getState().sections);
  const updateSection = (sectionId: string, content: Partial<SectionContent>) => {
    snapshot();
    useResumeStore.getState().updateSection(sectionId, content);
  };
  const addSection = (section: ResumeSection) => {
    snapshot();
    useResumeStore.getState().addSection(section);
    useEditorStore.getState().selectSection(section.id);
  };
  const removeSection = (sectionId: string) => {
    snapshot();
    useResumeStore.getState().removeSection(sectionId);
  };
  const reorderSections = (sections: ResumeSection[]) => {
    snapshot();
    useResumeStore.getState().reorderSections(sections);
  };

  // 正在编辑文字时，撤销/重做作用于那个字段自己的历史；否则作用于整份简历。
  const history = (direction: "undo" | "redo") => {
    const target = useFormatTarget.getState().target;
    if (target) target.history(direction);
    else applyHistory(direction);
  };
  keymap.bind({
    "mod+s": () => void useResumeStore.getState().flushPendingSave().catch(() => undefined),
    "mod+z": () => history("undo"),
    "mod+shift+z": () => history("redo"),
  });

  // 尚未移植的对话框：打开即告知并关闭，不留下看不见的打开状态。
  const pendingModal = signal("");
  useUIStore.subscribe((state) => {
    const name = state.activeModal ? PENDING_MODALS[state.activeModal] : undefined;
    if (!name || pendingModal() === name) return;
    pendingModal.set(name);
    pendingFeature(name);
    useUIStore.getState().closeModal();
    pendingModal.set("");
  });

  return (
    <View testID="editor" class="flex-1 bg-app-bg">
      <If
        when={resume()}
        else={
          <View class="flex-1 items-center justify-center">
            <View class="w-64 gap-4">
              <Skeleton class="h-8 w-full" />
              <Skeleton class="h-4 w-3/4" />
              <Skeleton class="h-64 w-full" />
            </View>
          </View>
        }
      >
        <If
          when={resume()!.template !== "original-docx"}
          else={
            <View class="flex-1">
              <Toolbar />
              <WorkspaceContext resumeId={id} originalDocument />
              <View class="flex-1 items-center justify-center p-8">
                <Text class="text-[13px] text-app-text-muted">“原文档编辑”尚未移植到 nsh 版本。</Text>
              </View>
            </View>
          }
        >
          <Toolbar />
          <WorkspaceContext resumeId={id} />
          <View class="min-h-0 flex-1 flex-row overflow-hidden">
            <Sidebar sections={store().sections} onAddSection={addSection} onRemoveSection={removeSection} onReorderSections={reorderSections} />
            <PreviewPanel />
            <RightPane resumeId={id} sections={store().sections} onUpdateSection={updateSection} onRemoveSection={removeSection} />
          </View>
        </If>
      </If>
      <ExportDialog open={modal() === "export"} resumeId={id} onClose={closeModal} />
      <ImportDialog open={modal() === "import"} targetResumeId={id} onClose={closeModal} />
      <VersionHistoryDialog open={modal() === "version-history"} resumeId={id} onClose={closeModal} onRestored={load} />
      <GrammarCheckDialog open={modal() === "grammar-check"} resumeId={id} onClose={closeModal} />
      <JdAnalysisDialog open={modal() === "jd-analysis"} resumeId={id} onClose={closeModal} />
      <JournalDialog open={modal() === "journal"} resumeId={id} onClose={closeModal} />
      <PracticeDialog open={modal() === "interview"} onClose={closeModal} />
      <FreeInterviewDialog open={modal() === "interview-free"} onClose={closeModal} />
      <TranslateDialog open={modal() === "translate"} resumeId={id} onClose={closeModal} />
      <CoverLetterDialog open={modal() === "cover-letter"} resumeId={id} onClose={closeModal} />
    </View>
  );
}
