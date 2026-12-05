import { cleanup, effect, signal, type StyleProp, type TextStyle, View } from "nsh";
import {
  chain,
  createRichEditor,
  defineExtension,
  redo,
  RichEditor,
  type RichEditorSession,
  setMark,
  setMeta,
  setTextSelection,
  StarterKit,
  undo,
  unsetAllMarks,
  unsetMark,
} from "nsh/base";
import { fromDoc, lineLengths, offsetToPos, posToOffset, styleOfMarks, toDoc, VALUE_MARKS, valueMarksIn } from "../../../lib/rich-doc";
import { commonStyle, type InlineRun, type InlineStyle, parseInline, parseParagraph, serializeInline } from "../../../lib/resume-text";
import { CJK_FONTS, LATIN_FONTS } from "../../../lib/theme-config";
import { cn } from "../../../lib/utils";
import { FormatControls } from "./FormatControls";
import { useFormatTarget } from "./format-target";
import { activeFieldReporter, FieldScopeContext } from "./scope";

const PX_PER_PT = 96 / 72;
const PADDING_Y = 6;
const BORDER = 1;
const SINGLE_LINE_HEIGHT = 36;
const MULTILINE_MIN_HEIGHT = 84;
/** 失去焦点后多久才算结束编辑：点格式栏按钮会短暂失焦，随后由按钮把焦点还回来。 */
const BLUR_GRACE_MS = 150;
/** 单行字段里按回车时附在事务上的标记。 */
const ENTER_META = "resumerEnter";
const TOGGLES = ["bold", "italic", "underline"] as const;
const INLINE_FONTS: Record<string, { screen: string }> = { ...CJK_FONTS, ...LATIN_FONTS };

const valueMark = (name: string) => defineExtension({ name, mark: { attrs: { value: {} } } });
// 回车不换行，只通知字段（列表行用它新增下一条）。优先级高于内置键位。
const singleLine = defineExtension({ name: "singleLine", priority: 1000, addKeyboardShortcuts: () => ({ Enter: setMeta(ENTER_META, true) }) });
// 只保留段落、文字与粗斜下划线、代码、撤销历史；其余块与标记简历文本用不到。
const kit = StarterKit.configure({
  heading: false, blockquote: false, bulletList: false, orderedList: false, taskList: false, taskItem: false, listItem: false,
  listKeymap: false, codeBlock: false, horizontalRule: false, image: false, typography: false, strike: false, link: false,
  textStyle: false, highlight: false, subscript: false, superscript: false, trailingNode: false, textAlign: false, hardBreak: false,
});

/** 带值样式在编辑框里的显示样式；与预览的 runCss 同一换算。 */
function markStyle(type: (typeof VALUE_MARKS)[number], value: string): TextStyle {
  if (type === "color") return { color: value };
  if (type === "size") return { fontSize: Number(value) * PX_PER_PT };
  if (type === "spacing") return { letterSpacing: Number(value) * PX_PER_PT };
  return { fontFamily: INLINE_FONTS[value]?.screen };
}

let nextId = 0;

/**
 * 所见即所得的简历文本框：选中文字即可设置中文字体、字号、颜色、粗斜下划线（顶部格式栏或选区旁的浮动工具条），
 * 显示的就是最终效果；存储仍是 resume-text 的内联标记，导出五端同一规格。
 */
export function RichTextInput(props: {
  value: string;
  onChange: (value: string) => void;
  /** 多行：回车换行；单行：回车触发 onEnter（列表行用它新增下一条） */
  multiline?: boolean;
  onEnter?: () => void;
  placeholder?: string;
  label: string;
  /** 字段路径，用于和预览联动（见 ActiveField.field）；不传则不联动 */
  field?: string;
  class?: string;
  /** 失去焦点后收成一行。 */
  collapseOnBlur?: boolean;
  /** 无边框的紧凑样式（标签里的输入）。 */
  bare?: boolean;
  autoFocus?: boolean;
  testID?: string;
  ref?: (editor: RichEditorSession) => void;
}) {
  const id = `rich-${++nextId}`;
  const multiline = !!props.multiline;
  const reporter = activeFieldReporter(FieldScopeContext(), () => props.field);
  const editor = createRichEditor({ extensions: [kit, ...VALUE_MARKS.map(valueMark), ...(multiline ? [] : [singleLine])], doc: toDoc([]) });
  props.ref?.(editor);

  const focused = signal(false);
  const selection = signal({ start: 0, end: 0 });
  const paragraph = signal<string | undefined>(undefined);
  const markStyles = signal<Record<string, StyleProp<TextStyle>>>({});
  const contentHeight = signal(0);
  /** 编辑器当前内容对应的标记串与片段指纹；外部传入同样的值时不重设内容。 */
  let value: string | null = null;
  /** 上一次从 props 收到的值。 */
  let received: string | null = null;
  let fingerprint = "";
  let releaseTimer: ReturnType<typeof setTimeout> | undefined;
  /** 字段已移除：排在后面的测量与回调不再访问编辑器。 */
  let disposed = false;

  const runs = (): InlineRun[] => fromDoc(editor.getJSON(), paragraph(), multiline ? "\n" : " ");
  const text = (current: InlineRun[]) => current.map((run) => run.text).join("");

  const padY = props.bare ? 1 : PADDING_Y;
  const border = props.bare ? 0 : BORDER;
  const measure = () =>
    requestAnimationFrame(() => {
      if (disposed) return;
      const doc = editor.getJSON();
      const lengths = lineLengths(doc);
      const end = offsetToPos(lengths, lengths.reduce((sum, length) => sum + length + 1, -1));
      const box = editor.coordsAtPos(end) as { y: number; height: number } | null;
      if (box) contentHeight.set(box.y + box.height + padY + border * 2);
    });

  const registerMarkStyles = (extra?: InlineStyle) => {
    const found = valueMarksIn(editor.getJSON());
    for (const type of VALUE_MARKS) if (extra?.[type] !== undefined) found.set(`${type}[value=${extra[type]}]`, { type, value: String(extra[type]) });
    const missing = [...found].filter(([key]) => !(key in markStyles()));
    if (missing.length) markStyles.set({ ...markStyles(), ...Object.fromEntries(missing.map(([key, mark]) => [key, markStyle(mark.type, mark.value)])) });
  };

  const currentStyle = (current: InlineRun[]): InlineStyle => {
    const { start, end } = selection();
    const stored = start === end ? editor.state.storedMarks : undefined;
    return { ...(stored ? styleOfMarks(stored) : commonStyle(current, start, end)), paragraph: paragraph() };
  };

  const refreshTarget = () => {
    const current = runs();
    useFormatTarget.getState().setTarget({
      id,
      style: currentStyle(current),
      hasSelection: selection().start !== selection().end,
      paragraph: multiline || !!props.onEnter,
      apply,
      clear: () => {
        editor.run(unsetAllMarks());
        refreshTarget();
      },
      focus: () => editor.focus(),
      history: (direction) => editor.run(direction === "undo" ? undo() : redo()),
    });
  };

  const emit = () => {
    const current = runs();
    const next = JSON.stringify(current);
    if (next === fingerprint) return;
    fingerprint = next;
    value = serializeInline(current);
    props.onChange(value);
  };

  function apply(patch: InlineStyle) {
    if ("paragraph" in patch) {
      paragraph.set(patch.paragraph);
      emit();
      measure();
    }
    const commands = [
      ...TOGGLES.filter((key) => key in patch).map((key) => (patch[key] ? setMark(key) : unsetMark(key))),
      ...VALUE_MARKS.filter((key) => key in patch).map((key) => (patch[key] === undefined ? unsetMark(key) : setMark(key, { value: String(patch[key]) }))),
    ];
    registerMarkStyles(patch);
    if (commands.length) editor.run(chain(commands));
    refreshTarget();
  }

  const report = () => reporter?.report(text(runs()), selection().start, selection().end);

  const release = () => {
    useFormatTarget.getState().release(id);
    reporter?.clear();
  };
  /** 焦点离开且没有打开着的格式浮层，才算结束编辑。 */
  const settle = () => {
    releaseTimer = undefined;
    if (disposed || editor.isFocused) return;
    if (useFormatTarget.getState().holds === 0) return release();
    const stop = useFormatTarget.subscribe((state) => {
      if (state.holds > 0) return;
      stop();
      releaseTimer = setTimeout(settle, BLUR_GRACE_MS);
    });
  };

  // 外部改了值（AI 改写、版本恢复、条目换位）才重设内容；自己写出去的值原样回来时跳过。
  effect(() => {
    const next = props.value ?? "";
    // 只对传入值本身的变化作出反应：刚写出去的修改还没回到 props 时，别的状态更新会让这里带着旧值重跑。
    if (next === received) return;
    received = next;
    if (next === value) return;
    value = next;
    const parsed = parseInline(next);
    fingerprint = JSON.stringify(parsed);
    paragraph.set(parsed[0]?.paragraph);
    editor.setContent(toDoc(parsed), "json");
    registerMarkStyles();
    measure();
  });

  editor.on("transaction", (event) => {
    if (((event as { meta?: string[] }).meta ?? []).includes(ENTER_META)) props.onEnter?.();
  });
  cleanup(() => {
    disposed = true;
    if (releaseTimer) clearTimeout(releaseTimer);
    release();
    editor.dispose();
  });

  const parts = () => parseParagraph(paragraph());
  const collapsed = () => !!props.collapseOnBlur && !focused() && useFormatTarget().target?.id !== id;
  const minHeight = () => (props.bare ? 20 : multiline ? MULTILINE_MIN_HEIGHT : SINGLE_LINE_HEIGHT);
  const height = () => (collapsed() ? minHeight() : Math.max(minHeight(), contentHeight() + ((parts()?.[0] ?? 0) + (parts()?.[1] ?? 0)) * PX_PER_PT));

  return (
    <RichEditor
      testID={props.testID}
      editor={editor}
      autoFocus={props.autoFocus}
      placeholder={props.placeholder}
      accessibilityLabel={props.label}
      class={cn(
        "w-full min-w-0 overflow-hidden rounded-md",
        props.bare ? "" : "border border-app-border bg-app-surface shadow-xs hover:border-app-text/25",
        focused() && !props.bare ? "border-app-accent" : "",
        props.class,
      )}
      style={{ height: height() }}
      classes={{
        content: props.bare ? "px-0.5" : "px-3 py-1.5",
        placeholder: "text-app-text-muted",
        nodes: { paragraph: props.bare ? "text-xs leading-5 text-app-text" : "text-sm leading-6 text-app-text" },
        marks: { bold: "font-bold", italic: "italic", underline: "underline", code: "rounded-[3px] bg-app-text/6 font-mono" },
      }}
      styles={{
        content: { paddingTop: padY + (parts()?.[0] ?? 0) * PX_PER_PT, paddingBottom: padY + (parts()?.[1] ?? 0) * PX_PER_PT },
        nodes: parts()?.[2] === undefined ? {} : { paragraph: { lineHeight: parts()![2] } },
        marks: markStyles(),
      }}
      bubbleMenu={
        focused() && selection().start !== selection().end ? (
          <View class="rounded-xl border border-app-border bg-app-surface p-1 shadow-lg">
            <FormatControls target={useFormatTarget().target?.id === id ? useFormatTarget().target : null} />
          </View>
        ) : undefined
      }
      onLayout={measure}
      onChange={() => {
        registerMarkStyles();
        emit();
        measure();
        report();
        refreshTarget();
      }}
      onSelectionChange={({ selection: next }) => {
        const lengths = lineLengths(editor.getJSON());
        selection.set({ start: posToOffset(lengths, next.from), end: posToOffset(lengths, next.to) });
        if (!focused()) return;
        report();
        refreshTarget();
      }}
      onFocus={() => {
        if (releaseTimer) clearTimeout(releaseTimer);
        releaseTimer = undefined;
        focused.set(true);
        report();
        refreshTarget();
      }}
      onBlur={() => {
        focused.set(false);
        releaseTimer = setTimeout(settle, BLUR_GRACE_MS);
      }}
    />
  );
}

/** 把光标放到字段末尾并取得焦点。 */
export function focusEnd(editor: RichEditorSession) {
  const lengths = lineLengths(editor.getJSON());
  editor.run(setTextSelection(offsetToPos(lengths, lengths.reduce((sum, length) => sum + length + 1, -1))));
  editor.focus();
}
