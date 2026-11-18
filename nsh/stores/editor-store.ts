import { create } from '../lib/store';
import type { ResumeSection } from '../types/resume';
import type { ResumeSnapshot } from '../types/editor';
import { MAX_UNDO_STACK } from '../lib/constants';
import { useResumeStore } from './resume-store';
import { resolveTheme } from '../lib/theme-config';

// 快照里存的是解析后的完整主题：撤销时整体覆盖，旧数据的 px 边距不会混进 mm 主题里。
// 延迟读取以避免静态导入环（resume-store 不引用 editor-store）。
const currentThemeConfig = () => {
  const raw = useResumeStore.getState().currentResume?.themeConfig;
  return raw ? resolveTheme(raw) : undefined;
};

/** A queued instruction for the AI chat panel. When resumeId is set, only the
 *  editor of that resume may consume it (cross-navigation handoff, e.g. derive
 *  tailored copy); a mismatching editor discards it to avoid misfires. */
export interface PendingAiMessage {
  text: string;
  resumeId?: string | null;
}

/** 从某条投递记录发起 AI 动作（JD 匹配 / 求职文案 / 模拟面试）时带过来的上下文。
 *  对话框打开时读取它预填 JD、公司、岗位；关闭时清空。 */
export interface ToolPrefill {
  focus?: string;
  practiceTarget?: import('../types/practice').PracticeTarget;
  practiceSessionId?: string;
  applicationId?: string;
  company?: string;
  role?: string;
  jd?: string;
  round?: string;
}

/** 右栏正在编辑的条目：预览高亮、条目卡展开、双向滚动都以它为准。itemId 为 null 表示该模块全部折叠。 */
export interface ActiveItem {
  sectionId: string;
  itemId: string | null;
}

/**
 * 右栏正在编辑的字段与选区（纯文本偏移）。预览据此高亮对应文字，让人知道正在改哪里。
 * field 是字段在条目里的路径：'description'、'highlights.2'、'company'……与预览里的 data-field 一致。
 */
export interface ActiveField {
  sectionId: string;
  itemId: string | null;
  field: string;
  /** 字段的纯文本（去掉标记），预览按它与渲染出的文字对齐 */
  text: string;
  start: number;
  end: number;
}

export type PendingModal = 'jd-analysis' | 'cover-letter' | 'interview' | 'version-history';

interface EditorStore {
  selectedSectionId: string | null;
  activeItem: ActiveItem | null;
  activeField: ActiveField | null;
  showAiChat: boolean;
  showThemeEditor: boolean;
  templatePart: "all" | "header" | "headings" | "body" | "sections";
  undoStack: ResumeSnapshot[];
  redoStack: ResumeSnapshot[];
  pendingAiMessage: PendingAiMessage | null;
  toolPrefill: ToolPrefill | null;
  /** 跨页跳转到编辑器后要自动打开的对话框（编辑器挂载完成即消费）。 */
  pendingModal: PendingModal | null;
  /** 打开版本历史时要预选中的版本（从投递记录"查看投递版本"跳转过来）。 */
  pendingVersionId: string | null;
  mobileActiveTab: "edit" | "preview";
  rightPaneTab: "edit" | "ai";

  selectSection: (id: string | null) => void;
  setActiveItem: (item: ActiveItem | null) => void;
  setActiveField: (field: ActiveField | null) => void;
  toggleAiChat: () => void;
  setShowAiChat: (show: boolean) => void;
  toggleThemeEditor: () => void;
  pushSnapshot: (sections: ResumeSection[]) => void;
  undo: (current: ResumeSection[]) => ResumeSnapshot | null;
  redo: (current: ResumeSection[]) => ResumeSnapshot | null;
  setPendingAiMessage: (message: PendingAiMessage | null) => void;
  setToolPrefill: (prefill: ToolPrefill | null) => void;
  setPendingModal: (modal: PendingModal | null) => void;
  setPendingVersionId: (id: string | null) => void;
  setMobileActiveTab: (tab: "edit" | "preview") => void;
  setRightPaneTab: (tab: "edit" | "ai") => void;
  reset: () => void;
}

export const useEditorStore = create<EditorStore>((set, get) => ({
  selectedSectionId: null,
  activeItem: null,
  activeField: null,
  showAiChat: false,
  showThemeEditor: false,
  templatePart: "all",
  undoStack: [],
  redoStack: [],
  pendingAiMessage: null,
  toolPrefill: null,
  pendingModal: null,
  pendingVersionId: null,
  mobileActiveTab: "edit",
  rightPaneTab: "edit",

  selectSection: (id) => set({ selectedSectionId: id }),
  setActiveItem: (item) => set({ activeItem: item }),
  setActiveField: (field) => set({ activeField: field }),
  toggleAiChat: () => set((s) => ({ showAiChat: !s.showAiChat })),
  setShowAiChat: (show) => set({ showAiChat: show }),
  toggleThemeEditor: () => set((s) => ({ showThemeEditor: !s.showThemeEditor })),

  pushSnapshot: (sections) => {
    const themeConfig = currentThemeConfig();
    set((state) => ({
      undoStack: [
        ...state.undoStack.slice(-MAX_UNDO_STACK + 1),
        { sections, themeConfig, template: useResumeStore.getState().currentResume?.template, timestamp: Date.now() },
      ],
      redoStack: [],
    }));
  },

  // GOTCHA: the stack entry being popped holds the state to RESTORE, so the
  // opposite stack must receive the CURRENT state (passed by the caller) —
  // pushing the popped snapshot instead would make redo a no-op.
  undo: (current) => {
    const { undoStack } = get();
    if (undoStack.length === 0) return null;
    const snapshot = undoStack[undoStack.length - 1];
    const themeConfig = currentThemeConfig();
    set((state) => ({
      undoStack: state.undoStack.slice(0, -1),
      redoStack: [...state.redoStack, { sections: current, themeConfig, template: useResumeStore.getState().currentResume?.template, timestamp: Date.now() }],
    }));
    return snapshot;
  },

  redo: (current) => {
    const { redoStack } = get();
    if (redoStack.length === 0) return null;
    const snapshot = redoStack[redoStack.length - 1];
    const themeConfig = currentThemeConfig();
    set((state) => ({
      redoStack: state.redoStack.slice(0, -1),
      undoStack: [...state.undoStack, { sections: current, themeConfig, template: useResumeStore.getState().currentResume?.template, timestamp: Date.now() }],
    }));
    return snapshot;
  },

  setPendingAiMessage: (message) => set({ pendingAiMessage: message }),
  setToolPrefill: (prefill) => set({ toolPrefill: prefill }),
  setPendingModal: (modal) => set({ pendingModal: modal }),
  setPendingVersionId: (id) => set({ pendingVersionId: id }),
  setMobileActiveTab: (tab) => set({ mobileActiveTab: tab }),
  setRightPaneTab: (tab) => set({ rightPaneTab: tab, showThemeEditor: false }),

  // GOTCHA: reset() runs on editor unmount (including resume switches). It must
  // NOT clear pendingAiMessage / toolPrefill / pendingModal / rightPaneTab —
  // they carry cross-navigation handoffs (e.g. "derive tailored copy" sets a
  // pending AI instruction, then navigates to the new copy's editor, which
  // consumes it after mount).
  reset: () =>
    set({
      selectedSectionId: null,
      activeItem: null,
      activeField: null,
      showAiChat: false,
      showThemeEditor: false,
      undoStack: [],
      redoStack: [],
      mobileActiveTab: "edit",
    }),
}));
