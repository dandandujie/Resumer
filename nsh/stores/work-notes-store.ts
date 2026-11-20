import { create } from "../lib/store";
import { isAIConfigured } from "../lib/api";
import { listen } from "../lib/native";
import * as api from "../lib/work-notes-api";
import type { WorkNote } from "../types/work-notes";
import { useUIStore } from "./ui-store";

interface WorkNotesStore {
  contexts: string[];
  /** 随记数据每变化一次加一：列表据此重新读取。 */
  revision: number;
  pending: Record<string, boolean>;
  errors: Record<string, string>;
  error: string;
  refresh: () => void;
  /** 让 AI 整理一条随记；未配置 AI 时改为打开设置。 */
  analyze: (note: WorkNote) => Promise<void>;
}

/** 随记的共享状态：各处的输入框、片段列表与小窗看到同一份变化。 */
export const useWorkNotesStore = create<WorkNotesStore>((set, get) => {
  const loadContexts = () =>
    api.noteContexts().then(
      (contexts) => set({ contexts, error: "" }),
      (cause) => set({ error: String((cause as Error)?.message || cause) }),
    );
  const changed = () => {
    set((state) => ({ revision: state.revision + 1, errors: api.noteAnalysisErrors() }));
    void loadContexts();
  };
  void listen("work-notes-changed", changed);
  void loadContexts();
  return {
    contexts: [],
    revision: 0,
    pending: {},
    errors: api.noteAnalysisErrors(),
    error: "",
    refresh: changed,
    analyze: async (note) => {
      if (!isAIConfigured()) {
        useUIStore.getState().setSettingsTab("ai");
        useUIStore.getState().openModal("settings");
        return;
      }
      if (get().pending[note.id]) return;
      set((state) => ({ pending: { ...state.pending, [note.id]: true }, errors: { ...state.errors, [note.id]: "" } }));
      try {
        await api.analyzeNote(note.id);
      } catch (cause) {
        set((state) => ({ errors: { ...state.errors, [note.id]: (cause as Error)?.message || String(cause) } }));
      } finally {
        set((state) => ({ pending: { ...state.pending, [note.id]: false } }));
      }
    },
  };
});
