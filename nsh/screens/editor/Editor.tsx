import { cleanup, keymap, signal, View } from "nsh";
import * as api from "../../lib/api";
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
import { OriginalDocumentEditor } from "./OriginalDocument";
import { PreviewPanel } from "./PreviewPanel";
import { RightPane } from "./RightPane";
import { Sidebar } from "./Sidebar";
import { applyHistory, Toolbar } from "./Toolbar";
import { WorkspaceContext } from "./WorkspaceContext";

const ORIGINAL_TEMPLATE = "original-docx";

/** 简历编辑器：左栏模块、中间纸张预览、右栏编辑。每次打开一份简历都会新建一个。 */
export function Editor(props: { id: string }) {
  const id = props.id;
  const store = () => useResumeStore();
  const resume = () => (store().currentResume?.id === id ? store().currentResume : null);
  const modal = () => useUIStore().activeModal;
  const closeModal = () => useUIStore.getState().closeModal();
  /** 原文档简历：保留导入的 DOCX 原样排版，有自己的编辑界面、保存与撤销。 */
  const original = () => resume()?.template === ORIGINAL_TEMPLATE;
  /** 恢复历史版本后递增，原文档画布随之重建。 */
  const documentGeneration = signal(0);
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
    "mod+s": () => !original() && void useResumeStore.getState().flushPendingSave().catch(() => undefined),
    "mod+z": () => !original() && history("undo"),
    "mod+shift+z": () => !original() && history("redo"),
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
          when={!original()}
          else={
            <View class="min-h-0 flex-1">
              <WorkspaceContext resumeId={id} originalDocument />
              <OriginalDocumentEditor resume={resume()!} generation={documentGeneration()} />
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
      <VersionHistoryDialog
        open={modal() === "version-history"}
        resumeId={id}
        onClose={closeModal}
        onRestored={async () => {
          await load();
          documentGeneration.update((value) => value + 1);
        }}
      />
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
