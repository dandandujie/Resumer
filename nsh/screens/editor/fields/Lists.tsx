import { cleanup, signal, View } from "nsh";
import { Button as BaseButton, Input as BaseInput, type RichEditorSession } from "nsh/base";
import { t } from "nsh/i18n";
import { plainText } from "../../../lib/resume-text";
import { Button } from "../../../ui/Button";
import { Icon } from "../../../ui/Icon";
import { Sortable, type SortHandle } from "../../../ui/Sortable";
import { AiRewriteMenu, type AiRewriteContext } from "./AiRewriteMenu";
import { FieldLabel } from "./Fields";
import { focusEnd, RichTextInput } from "./RichTextInput";
import { activeFieldReporter, FieldScopeContext } from "./scope";

/** 逗号（中英文）、顿号、分号、换行都当分隔符：粘贴一串技术栈会自动拆成多个标签。 */
const SEPARATORS = /[,，、;；\n]+/;
/** 标签宽度按字数估算：全角字、半角字各自的平均宽度，加上两侧留白。 */
const WIDE_CHAR_WIDTH = 13;
const NARROW_CHAR_WIDTH = 7.5;
const CHIP_PADDING = 12;
const CHIP_MIN_WIDTH = 48;
const CHIP_MAX_WIDTH = 280;

const splitTags = (text: string) => text.split(SEPARATORS).map((part) => part.trim()).filter(Boolean);
const move = <T,>(values: T[], from: number, to: number) => {
  const next = [...values];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};
const chipWidth = (label: string) => {
  const width = [...plainText(label)].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0xff ? WIDE_CHAR_WIDTH : NARROW_CHAR_WIDTH), CHIP_PADDING);
  return Math.min(CHIP_MAX_WIDTH, Math.max(CHIP_MIN_WIDTH, width));
};

export function Grip(props: { handle: SortHandle; label: string; class?: string }) {
  return (
    <View {...props.handle} role="button" accessibilityLabel={props.label} class={`items-center justify-center rounded p-1 hover:bg-app-hover ${props.class ?? ""}`}>
      <Icon name="gripVertical" size={14} color="app-text-muted" />
    </View>
  );
}

/** 逐行编辑的列表（亮点）：回车在下一行新增一条，可拖动排序；传 aiContext 时每行带改写菜单。 */
export function EditableList(props: {
  label: string;
  items: string[];
  placeholder?: string;
  /** 字段路径（如 'highlights'），第 i 行上报为 'highlights.i'，用于和预览联动 */
  field?: string;
  aiContext?: Omit<AiRewriteContext, "field">;
  onChange: (items: string[]) => void;
}) {
  const values = () => props.items || [];
  const editors: RichEditorSession[] = [];
  const focusRow = (index: number) => requestAnimationFrame(() => editors[index] && focusEnd(editors[index]));
  cleanup(() => (editors.length = 0));
  const insertAt = (index: number) => {
    props.onChange([...values().slice(0, index), "", ...values().slice(index)]);
    focusRow(index);
  };
  const rowField = (index: number) => (props.field ? `${props.field}.${index}` : undefined);
  return (
    <View class="gap-1.5">
      <FieldLabel>{props.label}</FieldLabel>
      <Sortable items={values()} itemKey="index" class="gap-1.5" onMove={(from, to) => props.onChange(move(values(), from, to))}>
        {(item, index, handle) => (
          <View class="min-w-0 flex-row items-start gap-1">
            <Grip handle={handle} label={t("editor.items.drag")} class="mt-1" />
            <View class="min-w-0 flex-1">
              <RichTextInput
                ref={(editor) => (editors[index()] = editor)}
                value={item()}
                onChange={(value) => props.onChange(values().map((current, i) => (i === index() ? value : current)))}
                onEnter={() => insertAt(index() + 1)}
                placeholder={props.placeholder}
                label={`${props.label} ${index() + 1}`}
                field={rowField(index())}
              />
            </View>
            {props.aiContext ? (
              <View class="pt-1">
                <AiRewriteMenu text={item()} context={{ ...props.aiContext, field: props.label, fieldPath: rowField(index()) }} />
              </View>
            ) : null}
            <Button
              variant="ghost"
              size="icon-xs"
              icon="x"
              label={t("editor.items.removeItem")}
              class="mt-1.5"
              onPress={() => props.onChange(values().filter((_, i) => i !== index()))}
            />
          </View>
        )}
      </Sortable>
      <Button variant="ghost" size="xs" icon="plus" class="h-7 self-start" onPress={() => insertAt(values().length)}>
        {t("common.add")}
      </Button>
    </View>
  );
}

/**
 * 技术栈、技能这类短词列表：标签式输入。回车或分隔符成标签，粘贴一串自动拆分；
 * 标签内可直接改字、设置格式；空输入框退格时聚焦最后一个标签。
 */
export function TagListInput(props: { label: string; items: string[]; placeholder?: string; field?: string; onChange: (items: string[]) => void }) {
  const values = () => props.items || [];
  const editors: RichEditorSession[] = [];
  const reporter = activeFieldReporter(FieldScopeContext(), () => props.field);
  const draft = signal("");

  /** 输入框里的文字成为标签。 */
  const commit = (text: string) => {
    const parts = splitTags(text);
    if (parts.length) props.onChange([...values(), ...parts]);
    draft.set("");
  };

  return (
    <View class="min-w-0 gap-1.5">
      <FieldLabel>{props.label}</FieldLabel>
      <View class="min-h-9 w-full flex-row flex-wrap items-center gap-1.5 rounded-md border border-app-border bg-app-surface px-2 py-1.5 shadow-xs hover:border-app-text/25">
        <Sortable items={values()} itemKey="index" class="flex-row flex-wrap items-center gap-1.5" onMove={(from, to) => props.onChange(move(values(), from, to))}>
          {(item, index, handle) => (
            <View class="max-w-full flex-row items-center gap-0.5 rounded-md border border-app-border bg-app-surface-muted py-0.5 pr-0.5 pl-1 hover:border-app-text/25">
              <Grip handle={handle} label={`${props.label} ${index() + 1} ↕`} class="p-0" />
              <View style={{ width: chipWidth(item()) }}>
                <RichTextInput
                  bare
                  ref={(editor) => (editors[index()] = editor)}
                  value={item()}
                  onChange={(value) => props.onChange(values().map((current, i) => (i === index() ? value : current)))}
                  field={props.field ? `${props.field}.${index()}` : undefined}
                  label={`${props.label} ${index() + 1}`}
                />
              </View>
              <BaseButton
                accessibilityLabel={`${t("editor.items.removeItem")} ${plainText(item())}`}
                onPress={() => props.onChange(values().filter((_, i) => i !== index()))}
                class="size-4 items-center justify-center rounded opacity-60 hover:bg-app-hover hover:opacity-100"
              >
                <Icon name="x" size={12} color="app-text-muted" />
              </BaseButton>
            </View>
          )}
        </Sortable>
        <BaseInput
          value={draft()}
          accessibilityLabel={props.label}
          placeholder={values().length ? "" : props.placeholder || props.label}
          submitBehavior="submit"
          onChange={({ value }) => {
            // 输入了分隔符就立刻成标签
            if (SEPARATORS.test(value)) commit(value);
            else draft.set(value);
          }}
          onSubmit={() => commit(draft())}
          onKeyPress={({ key }) => {
            const last = editors[values().length - 1];
            if (key === "Backspace" && !draft() && last) focusEnd(last);
          }}
          onFocus={() => reporter?.report(values().join(", "), 0, 0)}
          onBlur={() => {
            reporter?.clear();
            if (draft().trim()) commit(draft());
          }}
          class="h-6 min-w-24 flex-1 px-1 text-sm text-app-text placeholder:text-app-text-muted"
        />
      </View>
    </View>
  );
}
