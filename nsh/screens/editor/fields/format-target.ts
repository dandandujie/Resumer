import type { InlineStyle } from "../../../lib/resume-text";
import { create } from "../../../lib/store";

/**
 * 当前获得焦点的富文本字段对外暴露的格式操作。顶部格式栏与选区旁的浮动工具条
 * 都通过它操作同一个字段，所以两处按钮的按下态、字体字号永远一致。
 */
export interface FormatTarget {
  id: string;
  /** 选区（或光标处接下来要输入的文字）统一的样式 */
  style: InlineStyle;
  hasSelection: boolean;
  paragraph?: boolean;
  apply: (patch: InlineStyle) => void;
  clear: () => void;
  focus: () => void;
  /** 字段自己的撤销栈：在字段里按撤销/重做时走它，而不是整份简历的撤销。 */
  history: (direction: "undo" | "redo") => void;
}

interface FormatTargetStore {
  target: FormatTarget | null;
  /** 打开着的格式浮层数：大于 0 时字段即使失去焦点也仍是格式目标。 */
  holds: number;
  setTarget: (target: FormatTarget) => void;
  release: (id: string) => void;
  hold: (held: boolean) => void;
}

export const useFormatTarget = create<FormatTargetStore>((set, get) => ({
  target: null,
  holds: 0,
  setTarget: (target) => set({ target }),
  release: (id) => {
    if (get().target?.id === id) set({ target: null });
  },
  hold: (held) => set((state) => ({ holds: Math.max(0, state.holds + (held ? 1 : -1)) })),
}));
