import { context } from "nsh";
import { useEditorStore } from "../../../stores/editor-store";

/** 字段所在的模块与条目；模块卡（itemId 为 null）与条目卡各提供一层。 */
export interface FieldScope {
  sectionId: string;
  itemId: string | null;
}

export const FieldScopeContext = context<FieldScope | null>(null);

export interface ActiveFieldReporter {
  report: (text: string, start: number, end: number) => void;
  clear: () => void;
}

/**
 * 字段向预览报告"正在编辑哪里、选中了哪几个字"。
 * 没有 field 或不在模块作用域里（比如对话框里的输入框）时返回 null，不参与联动。
 */
export function activeFieldReporter(scope: FieldScope | null, field: () => string | undefined): ActiveFieldReporter | null {
  if (!scope) return null;
  const { setActiveField } = useEditorStore.getState();
  return {
    report: (text, start, end) => {
      const path = field();
      if (path) setActiveField({ ...scope, field: path, text, start, end });
    },
    clear: () => {
      const current = useEditorStore.getState().activeField;
      if (current?.sectionId === scope.sectionId && current.itemId === scope.itemId && current.field === field()) setActiveField(null);
    },
  };
}
