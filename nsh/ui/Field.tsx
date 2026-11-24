import { type InputRef, Text, View } from "nsh";
import { DatePicker as BaseDatePicker, Input as BaseInput, Select as BaseSelect, type SelectEntry } from "nsh/base";
import { cn } from "../lib/utils";
import { type ColorToken, Icon, type IconName } from "./Icon";

const FIELD = "rounded-md border border-app-border bg-app-field px-3 text-xs text-app-text placeholder:text-app-text-muted focus:outline-2 focus:outline-offset-1 focus:outline-app-accent disabled:opacity-50";

/** 单行输入框：默认 36 高，class 里给 h-* 可改。 */
export function Input(props: {
  value: string;
  placeholder?: string;
  label?: string;
  icon?: IconName;
  disabled?: boolean;
  autoFocus?: boolean;
  /** 隐藏输入的文字（密钥、密码）。 */
  secret?: boolean;
  /** 出现时选中全部文字（就地重命名：直接键入即替换）。 */
  selectAll?: boolean;
  /** 不画边线、不留左右内边距：外框由所在的行给出（浮层顶部的搜索行）。 */
  plain?: boolean;
  /** 右端留出一个图标按钮的位置（调用方把按钮叠放在那里）。 */
  trailingSpace?: boolean;
  class?: string;
  testID?: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  onBlur?: () => void;
  onKeyPress?: (key: string) => void;
}) {
  return (
    <View class={cn("h-9 justify-center", props.class)}>
      <BaseInput
        ref={(input: InputRef) => props.selectAll && input.setSelection(0, props.value.length)}
        testID={props.testID}
        value={props.value}
        placeholder={props.placeholder}
        accessibilityLabel={props.label ?? props.placeholder}
        disabled={props.disabled}
        autoFocus={props.autoFocus}
        masked={props.secret}
        onChange={({ value }) => props.onChange(value)}
        onSubmit={props.onSubmit}
        onBlur={props.onBlur}
        onKeyPress={({ key }) => props.onKeyPress?.(key)}
        class={cn(FIELD, "h-full w-full", props.icon ? "pl-8" : "", props.plain ? "border-0 px-0" : "", props.trailingSpace ? "pr-10" : "")}
      />
      {props.icon ? (
        <View class="pointer-events-none absolute left-2.5">
          <Icon name={props.icon} size={14} color="app-text-muted" />
        </View>
      ) : null}
    </View>
  );
}

/**
 * 手写样式的搜索框（原界面里不走通用输入框的几处）：图标与输入同在一个外框里，输入本身无边线、无底色，
 * 占位文字为正文色的一半（nsh 不指定占位色时即如此）。外框的高度、圆角、留白、图标间距与底色由 class 给出。
 */
export function SearchField(props: { value: string; placeholder: string; iconTone?: ColorToken; class?: string; onChange: (value: string) => void }) {
  return (
    <View class={cn("flex-row items-center border border-app-border focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-app-accent", props.class)}>
      <Icon name="search" size={14} color={props.iconTone ?? "app-text-muted"} />
      <BaseInput
        value={props.value}
        placeholder={props.placeholder}
        accessibilityLabel={props.placeholder}
        onChange={({ value }) => props.onChange(value)}
        class="h-full min-w-0 flex-1 text-xs text-app-text"
      />
    </View>
  );
}

/** 多行输入框。 */
export function Textarea(props: {
  value: string;
  placeholder?: string;
  label?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  class?: string;
  testID?: string;
  onChange: (value: string) => void;
}) {
  return (
    <BaseInput
      multiline
      testID={props.testID}
      value={props.value}
      placeholder={props.placeholder}
      accessibilityLabel={props.label ?? props.placeholder}
      disabled={props.disabled}
      autoFocus={props.autoFocus}
      onChange={({ value }) => props.onChange(value)}
      class={cn(FIELD, "min-h-16 py-2 leading-5", props.class)}
    />
  );
}

/** 表单项标题：14px、单倍行高；small 为 12px。与控件的间距由调用方的 gap 给出。 */
export function Label(props: { children: string; small?: boolean }) {
  return <Text class={cn("font-medium text-app-text", props.small ? "text-xs" : "text-sm leading-none")}>{props.children}</Text>;
}

function Option(props: { item: SelectEntry; prefix?: string }) {
  return (
    <View class="min-h-[34px] flex-row items-center gap-2 px-2">
      {props.prefix ? <Text class="mr-2 text-xs leading-[1.5]">{props.prefix}</Text> : null}
      <Text class="min-w-0 flex-1 truncate text-xs leading-[1.5] text-app-text-secondary group-focus:text-app-text group-selected:text-app-text">
        {props.item.title}
      </Text>
      <View class="opacity-0 group-selected:opacity-100">
        <Icon name="check" size={14} color="app-text" />
      </View>
    </View>
  );
}

const DEFAULT_TONE: ColorToken = "app-text-secondary";

/** 应用内唯一的下拉选择器：8px 圆角、带边线的触发器（36 高，sm 为 32），12px 圆角弹层，34px 选项行高。 */
export function Select<T extends string>(props: {
  value: T;
  /** prefix 是文字前的符号（如国旗），与文字相隔 16。 */
  options: { value: T; label: string; prefix?: string; disabled?: boolean }[];
  label: string;
  disabled?: boolean;
  size?: "default" | "sm";
  /** 当前值的文字颜色（状态类选择用语义色区分）。 */
  tone?: ColorToken;
  /** 触发器里文字前的图标。 */
  icon?: IconName;
  class?: string;
  testID?: string;
  onChange: (value: T) => void;
}) {
  const prefixOf = (value: unknown) => props.options.find((option) => option.value === value)?.prefix;
  const title = () => props.options.find((option) => option.value === props.value)?.label ?? "";
  const tone = (): ColorToken => props.tone ?? DEFAULT_TONE;
  return (
    <BaseSelect
      testID={props.testID}
      items={props.options.map((option) => ({ value: option.value, title: option.label, disabled: option.disabled }))}
      value={props.value}
      disabled={props.disabled}
      accessibilityLabel={props.label}
      offset={4}
      margin={12}
      onChange={({ value }) => value !== null && props.onChange(value as T)}
      class={props.class}
      popupClass="max-w-[360px] rounded-xl border border-app-border bg-app-surface p-[5px] shadow-[0_8px_28px_#00000014]"
      itemClass="group rounded-[7px] focus:bg-app-hover selected:bg-app-accent-soft disabled:opacity-40"
      renderItem={(item) => <Option item={item} prefix={prefixOf(item.value)} />}
      trigger={
        <View
          class={cn(
            "min-w-0 flex-row items-center gap-2.5 rounded-(--radius-control) border border-app-border bg-app-control px-[11px] transition-colors duration-[140ms] hover:border-app-text-muted hover:bg-app-hover focus:outline-2 focus:outline-offset-1 focus:outline-app-accent",
            props.size === "sm" ? "h-8" : "h-9",
            props.disabled ? "opacity-45" : "",
          )}
        >
          {props.icon ? <Icon name={props.icon} size={14} color="app-text-muted" /> : null}
          {prefixOf(props.value) ? <Text class="mr-1.5 text-xs leading-[1.5]">{prefixOf(props.value)}</Text> : null}
          <Text class={`min-w-0 flex-1 truncate text-xs leading-[1.5] text-${tone()}`}>{title()}</Text>
          <View class="opacity-50">
            <Icon name="chevronDown" size={16} color="app-text-muted" />
          </View>
        </View>
      }
    />
  );
}

/** 日期（或日期加时间）选择：值为 `YYYY-MM-DD`，带时间时为 `YYYY-MM-DDTHH:mm`；空串表示未填。 */
export function DateField(props: { value: string; label: string; time?: boolean; class?: string; onChange: (value: string) => void }) {
  return (
    <BaseDatePicker
      value={props.value || null}
      timePrecision={props.time ? "minute" : undefined}
      cleanable
      accessibilityLabel={props.label}
      offset={4}
      margin={12}
      onChange={({ value }) => props.onChange(typeof value === "string" ? value.slice(0, props.time ? 16 : 10) : "")}
      class={cn("flex-row items-center gap-1", props.class)}
      popupClass="rounded-(--radius-control) border border-app-border bg-popover p-3 shadow-[0_8px_24px_#0000001a]"
      contentClass="gap-3"
      headerClass="mb-2 flex-row items-center justify-between text-xs font-medium text-app-text"
      rowClass="flex-row"
      itemClass="size-8 items-center justify-center rounded-md text-xs text-app-text hover:bg-app-hover selected:bg-app-text selected:text-app-surface disabled:opacity-40 data-today:font-bold data-outside:text-app-text-muted"
      timeClass="flex-row items-center justify-between border-t border-app-border pt-2"
      timeLabel={<Text class="text-xs text-app-text-muted">时间</Text>}
      timeFieldClass="flex-row rounded-md border border-app-border bg-app-field px-2 py-1 text-xs text-app-text"
      trigger={
        <View class={cn(FIELD, "h-9 min-w-0 flex-1 flex-row items-center justify-between gap-2")}>
          <Text class={`text-xs ${props.value ? "text-app-text" : "text-app-text-muted"}`}>{props.value ? props.value.replace("T", " ") : props.time ? "年/月/日 --:--" : "年/月/日"}</Text>
          <Icon name="calendarDays" size={14} color="app-text-muted" />
        </View>
      }
    />
  );
}
