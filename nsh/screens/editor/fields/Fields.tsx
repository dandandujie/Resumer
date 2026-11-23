import { type JSX, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import { normalizeMonth, restyleDate } from "../../../lib/resume-date";
import { parseInline, plainText, replaceText, serializeInline } from "../../../lib/resume-text";
import { Button } from "../../../ui/Button";
import { Popover, Switch } from "../../../ui/Controls";
import { Icon } from "../../../ui/Icon";
import { Menu } from "../../../ui/Overlay";
import { AiRewriteMenu, type AiRewriteContext } from "./AiRewriteMenu";
import { RichTextInput } from "./RichTextInput";

const MONTHS = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"] as const;

export const FieldLabel = (props: { children: string }) => <Text class="text-xs font-medium text-app-text-muted">{props.children}</Text>;

/** 并排的字段：等宽多列。 */
export function FieldRow(props: { children?: JSX.Element }) {
  return <View class="grid grid-cols-2 gap-3">{props.children}</View>;
}

/** 单行字段：失去焦点后收成一行。 */
export function EditableText(props: { label: string; value: string; placeholder?: string; field?: string; onChange: (value: string) => void }) {
  return (
    <View class="min-w-0 gap-1.5">
      <FieldLabel>{props.label}</FieldLabel>
      <RichTextInput value={props.value || ""} onChange={props.onChange} placeholder={props.placeholder || props.label} label={props.label} field={props.field} collapseOnBlur />
    </View>
  );
}

/** 多行字段；传 aiContext 时标签行带「AI 改写这一条」菜单。 */
export function EditableRichText(props: {
  label: string;
  value: string;
  placeholder?: string;
  field?: string;
  aiContext?: Omit<AiRewriteContext, "field">;
  onChange: (value: string) => void;
}) {
  return (
    <View class="gap-1.5">
      <View class="min-h-6 flex-row items-center justify-between gap-2">
        <FieldLabel>{props.label}</FieldLabel>
        {props.aiContext ? <AiRewriteMenu text={props.value || ""} context={{ ...props.aiContext, field: props.label, fieldPath: props.field }} /> : null}
      </View>
      <RichTextInput multiline value={props.value || ""} onChange={props.onChange} placeholder={props.placeholder || props.label} label={props.label} field={props.field} />
    </View>
  );
}

/** 年月字段：可直接键入，也可从月份面板选择；allowCurrent 时带「至今」开关。 */
export function EditableDate(props: {
  label: string;
  value: string;
  current?: boolean;
  allowCurrent?: boolean;
  field?: string;
  onChange: (value: string) => void;
  onCurrentChange?: (current: boolean) => void;
}) {
  const open = signal(false);
  const selected = () => normalizeMonth(props.value).split("-");
  const browseYear = signal(new Date().getFullYear());
  // 识别不了的写法（如 `2023`、`Summer 2022`）原样保留，绝不清空用户输入。
  const commit = (next: string) => props.onChange(restyleDate(props.value, normalizeMonth(next) || next.trim()));
  const pick = (value: string) => {
    if (value) commit(value);
    else props.onChange("");
    open.set(false);
  };
  return (
    <View class="min-w-0 gap-1.5">
      <FieldLabel>{props.label}</FieldLabel>
      <View class="flex-row gap-1">
        <View class="min-w-0 flex-1">
          <If
            when={!props.current}
            else={<View class="px-3 py-2"><Text class="text-sm text-app-text-muted">{t("editor.fields.current")}</Text></View>}
          >
            <RichTextInput value={props.value} onChange={props.onChange} placeholder="YYYY.MM" label={props.label} field={props.field} />
          </If>
        </View>
        <Popover
          open={open()}
          align="end"
          class="w-56 gap-3 p-3"
          onOpenChange={(next) => {
            open.set(next);
            if (next) browseYear.set(Number(selected()[0]) || new Date().getFullYear());
          }}
          trigger={<Button variant="outline" size="icon-sm" icon="calendarDays" label={props.label} class="size-9" />}
        >
          <View class="flex-row items-center justify-between">
            <Button variant="ghost" size="icon-xs" icon="chevronLeft" label={String(browseYear() - 1)} class="size-7" onPress={() => browseYear.update((year) => year - 1)} />
            <Text class="text-sm font-medium text-app-text">{String(browseYear())}</Text>
            <Button variant="ghost" size="icon-xs" icon="chevronRight" label={String(browseYear() + 1)} class="size-7" onPress={() => browseYear.update((year) => year + 1)} />
          </View>
          <View class="grid grid-cols-4 gap-1">
            <Each of={MONTHS}>
              {(month) => (
                <Button
                  variant={selected()[0] === String(browseYear()) && selected()[1] === month() ? "selected" : "ghost"}
                  size="sm"
                  class="px-0"
                  onPress={() => pick(`${browseYear()}-${month()}`)}
                >
                  {t(`editor.fields.months.${month()}`)}
                </Button>
              )}
            </Each>
          </View>
          <If when={props.value}>
            <Button variant="ghost" size="xs" class="h-7 w-full" onPress={() => pick("")}>
              {t("editor.fields.clear")}
            </Button>
          </If>
        </Popover>
      </View>
      <If when={props.allowCurrent}>
        <View class="flex-row items-center gap-2 pt-0.5">
          <Switch checked={!!props.current} label={t("editor.fields.current")} onChange={(current) => props.onCurrentChange?.(current)} />
          <Text class="text-xs text-app-text-muted">{t("editor.fields.current")}</Text>
        </View>
      </If>
    </View>
  );
}

/** 可自由填写、也可从候选里选的字段；选择只替换文字，保留已有格式。 */
export function EditableSelect(props: { label: string; value: string; options: string[]; placeholder?: string; field?: string; onChange: (value: string) => void }) {
  const value = () => props.value || "";
  const choose = (next: string) => props.onChange(serializeInline(replaceText(parseInline(value()), 0, plainText(value()).length, next)));
  return (
    <View class="min-w-0 gap-1.5">
      <FieldLabel>{props.label}</FieldLabel>
      <View class="flex-row items-start gap-1">
        <View class="min-w-0 flex-1">
          <RichTextInput value={value()} onChange={props.onChange} field={props.field} label={props.label} placeholder={props.placeholder || props.label} collapseOnBlur />
        </View>
        <Menu
          class="max-h-[320px]"
          items={props.options.map((option) => ({ label: option, icon: plainText(value()) === option ? ("check" as const) : undefined, onSelect: () => choose(option) }))}
          trigger={<Button variant="outline" size="icon-sm" icon="chevronDown" label={props.label} class="size-9" />}
        />
        <If when={value()}>
          <BaseButton accessibilityLabel={`${props.label} ×`} onPress={() => props.onChange("")} class="mt-2 rounded p-0.5 opacity-70 hover:opacity-100">
            <Icon name="x" size={12} color="app-text-muted" />
          </BaseButton>
        </If>
      </View>
    </View>
  );
}
