import { cleanup, signal, Text, View } from "nsh";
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
/** 超过该长度的条目以整行卡片呈现，短词则保持精致胶囊标签。 */
const WIDE_TAG_CHARS = 18;

const splitTags = (text: string) => text.split(SEPARATORS).map((part) => part.trim()).filter(Boolean);
const move = <T,>(values: T[], from: number, to: number) => {
  const next = [...values];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};
const isWideTag = (label: string) => {
  const text = plainText(label);
  const weight = [...text].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0xff ? 1.6 : 1), 0);
  return weight > WIDE_TAG_CHARS;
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
 * 技术栈、技能列表：默认呈现为轻量胶囊标签（长条目自动切换为紧凑整行卡片），直接拖动标签即可排序，
 * 点击任意标签进入内联富文本编辑；回车或分隔符快速新增，粘贴一串自动拆分。
 */
export function TagListInput(props: { label: string; items: string[]; placeholder?: string; field?: string; onChange: (items: string[]) => void }) {
  const values = () => props.items || [];
  const editing = signal<number | null>(null);
  const reporter = activeFieldReporter(FieldScopeContext(), () => props.field);
  const draft = signal("");

  /** 输入框里的文字成为标签。 */
  const commit = (text: string) => {
    const parts = splitTags(text);
    if (parts.length) props.onChange([...values(), ...parts]);
    draft.set("");
  };
  const removeAt = (idx: number) => {
    if (editing() === idx) editing.set(null);
    else if (editing() !== null && editing()! > idx) editing.set(editing()! - 1);
    props.onChange(values().filter((_, i) => i !== idx));
  };

  return (
    <View class="min-w-0 gap-1.5">
      <FieldLabel>{props.label}</FieldLabel>
      <View class="w-full min-w-0 gap-2 overflow-hidden rounded-lg border border-app-border bg-app-surface p-2.5 shadow-xs hover:border-app-text/20">
        <If when={values().length > 0}>
          <Sortable
            items={values()}
            itemKey="index"
            class="w-full min-w-0 flex-row flex-wrap items-start gap-1.5"
            itemClass="max-w-full"
            onMove={(from, to) => {
              editing.set(null);
              props.onChange(move(values(), from, to));
            }}
          >
            {(item, index, handle) => {
              const wide = () => isWideTag(item());
              const active = () => editing() === index();
              return (
                <If
                  when={active()}
                  else={
                    <View
                      {...handle}
                      class={
                        wide()
                          ? "w-full flex-row items-start gap-2 rounded-lg bg-app-hover/70 px-2.5 py-1.5 hover:bg-app-hover"
                          : "max-w-full flex-row items-center gap-1 rounded-full bg-app-hover/75 py-1 pr-1.5 pl-2.5 hover:bg-app-hover"
                      }
                    >
                      <BaseButton
                        accessibilityLabel={`${props.label} ${index() + 1}`}
                        onPress={() => editing.set(index())}
                        class={wide() ? "min-w-0 flex-1 items-start" : "min-w-0 shrink items-start"}
                      >
                        <Text class={wide() ? "text-xs leading-[18px] text-app-text" : "text-xs leading-4 font-medium text-app-text"}>{plainText(item()) || "…"}</Text>
                      </BaseButton>
                      <BaseButton
                        accessibilityLabel={`${t("editor.items.removeItem")} ${plainText(item())}`}
                        onPress={() => removeAt(index())}
                        class={`size-4 shrink-0 items-center justify-center rounded-full opacity-45 hover:bg-app-border/70 hover:opacity-100 ${wide() ? "mt-0.5" : ""}`}
                      >
                        <Icon name="x" size={11} color="app-text-secondary" />
                      </BaseButton>
                    </View>
                  }
                >
                  <View class="w-full flex-row items-center gap-1.5 rounded-lg border border-app-accent bg-app-bg px-2 py-1">
                    <View class="min-w-0 flex-1">
                      <RichTextInput
                        bare
                        autoFocus
                        value={item()}
                        onChange={(value) => props.onChange(values().map((current, i) => (i === index() ? value : current)))}
                        onEnter={() => editing.set(null)}
                        field={props.field ? `${props.field}.${index()}` : undefined}
                        label={`${props.label} ${index() + 1}`}
                      />
                    </View>
                    <Button variant="ghost" size="xs" onPress={() => editing.set(null)}>
                      {t("common.done")}
                    </Button>
                  </View>
                </If>
              );
            }}
          </Sortable>
        </If>
        <View class={`flex-row items-center gap-1.5 ${values().length ? "border-t border-app-border/60 pt-1.5" : ""}`}>
          <Icon name="plus" size={13} color="app-text-muted" />
          <BaseInput
            value={draft()}
            accessibilityLabel={props.label}
            placeholder={values().length ? "输入后回车或用逗号分隔添加…" : props.placeholder || props.label}
            submitBehavior="submit"
            onChange={({ value }) => {
              // 输入了分隔符就立刻成标签
              if (SEPARATORS.test(value)) commit(value);
              else draft.set(value);
            }}
            onSubmit={() => commit(draft())}
            onKeyPress={({ key }) => {
              if (key === "Backspace" && !draft() && values().length > 0) editing.set(values().length - 1);
            }}
            onFocus={() => reporter?.report(values().join(", "), 0, 0)}
            onBlur={() => {
              reporter?.clear();
              if (draft().trim()) commit(draft());
            }}
            class="h-6 min-w-0 flex-1 text-xs text-app-text placeholder:text-app-text-muted"
          />
        </View>
      </View>
    </View>
  );
}
