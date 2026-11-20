import { type JSX, Text, View } from "nsh";
import { Button as BaseButton, Checkbox as BaseCheckbox, Popover as BasePopover, Slider as BaseSlider, Switch as BaseSwitch } from "nsh/base";
import { cn } from "../lib/utils";
import { Icon, type IconName } from "./Icon";

/** 开关：36×20 轨道，16 圆钮。 */
export function Switch(props: { checked: boolean; label: string; disabled?: boolean; testID?: string; onChange: (checked: boolean) => void }) {
  return (
    <BaseSwitch
      testID={props.testID}
      checked={props.checked}
      disabled={props.disabled}
      accessibilityLabel={props.label}
      onChange={({ checked }) => props.onChange(checked)}
      trackClass="h-5 w-9 shrink-0 justify-center rounded-full bg-app-border p-0.5 transition-colors checked:bg-app-accent disabled:opacity-50"
      thumbClass="size-4 rounded-full bg-white shadow-sm transition-transform checked:translate-x-4"
    />
  );
}

/** 滑杆：6px 轨道，16px 圆钮。onCommit 在松手时触发一次。 */
export function Slider(props: {
  value: number;
  min: number;
  max: number;
  step: number;
  label: string;
  class?: string;
  onChange: (value: number) => void;
  onCommit?: () => void;
}) {
  return (
    <BaseSlider
      value={props.value}
      min={props.min}
      max={props.max}
      step={props.step}
      accessibilityLabel={props.label}
      onChange={({ value }) => props.onChange(value as number)}
      onChangeEnd={() => props.onCommit?.()}
      class={cn("h-5 w-full justify-center", props.class)}
      trackClass="h-5 justify-center"
      indicatorClass="h-1.5 rounded-full bg-app-surface-muted"
      rangeClass="rounded-full bg-app-accent"
      thumbClass="size-4 rounded-full border border-app-border bg-white shadow-sm hover:shadow-md focus:outline-2 focus:outline-app-accent"
    />
  );
}

/** 等宽页签：一排互斥选项，选中项为白色浮起的圆角块。 */
export function Tabs<T extends string>(props: {
  label: string;
  value: T;
  options: { value: T; label: string; icon?: IconName }[];
  onChange: (value: T) => void;
}): JSX.Element {
  return (
    <View accessibilityLabel={props.label} class="h-9 w-full flex-row items-center rounded-lg bg-app-surface-muted p-0.5">
      <Each of={props.options} key={(option) => option.value}>
        {(option) => (
          <BaseButton
            selected={props.value === option().value}
            onPress={() => props.onChange(option().value)}
            class="h-full flex-1 flex-row items-center justify-center gap-1.5 rounded-md px-2 transition-colors duration-[120ms] selected:bg-app-surface selected:shadow-sm focus:outline-2 focus:outline-app-accent"
          >
            {option().icon ? <Icon name={option().icon!} size={14} color={props.value === option().value ? "app-text" : "app-text-muted"} /> : null}
            <Text class={`text-[13px] font-medium ${props.value === option().value ? "text-app-text" : "text-app-text-muted"}`}>{option().label}</Text>
          </BaseButton>
        )}
      </Each>
    </View>
  );
}

/** 浮层：触发器由调用方给出，内容为任意界面。 */
export function Popover(props: {
  open: boolean;
  trigger: JSX.Element;
  align?: "start" | "center" | "end";
  class?: string;
  children?: JSX.Element;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <BasePopover
      open={props.open}
      trigger={props.trigger}
      placement="bottom"
      align={props.align ?? "start"}
      offset={4}
      margin={8}
      onOpenChange={({ open }) => props.onOpenChange(open)}
      popupClass={cn("rounded-xl border border-app-border bg-app-surface p-1 shadow-lg", props.class)}
      popupStartingClass="opacity-0"
    >
      {props.children}
    </BasePopover>
  );
}

/** 可折叠分组：标题行点按展开或收起。 */
export function Disclosure(props: { title: string; open: boolean; class?: string; children?: JSX.Element; onToggle: () => void }) {
  return (
    <View class={cn("rounded-lg border border-app-border bg-app-surface", props.class)}>
      <BaseButton
        accessibilityLabel={props.title}
        onPress={props.onToggle}
        class="flex-row items-center justify-between px-3 py-2 focus:outline-2 focus:outline-app-accent"
      >
        <Text class="text-xs font-semibold text-app-text-secondary">{props.title}</Text>
        <View style={{ transform: [{ rotate: props.open ? "180deg" : "0deg" }] }}>
          <Icon name="chevronDown" size={14} color="app-text-secondary" />
        </View>
      </BaseButton>
      <If when={props.open}>
        <View class="gap-3 border-t border-app-border p-3">{props.children}</View>
      </If>
    </View>
  );
}

/** 复选框：16px 方框加可选的文字；文字不给时必须给 label 作为无障碍名称。 */
export function Checkbox(props: { checked: boolean; children?: string; label?: string; disabled?: boolean; class?: string; onChange: (checked: boolean) => void }) {
  return (
    <BaseCheckbox
      checked={props.checked}
      disabled={props.disabled}
      accessibilityLabel={props.label ?? props.children}
      onChange={({ checked }) => props.onChange(checked)}
      class={cn("flex-row items-start gap-2 disabled:opacity-50 focus:outline-2 focus:outline-offset-[3px] focus:outline-app-accent", props.class)}
    >
      <View class={`mt-0.5 size-4 shrink-0 items-center justify-center rounded border ${props.checked ? "border-app-text bg-app-text" : "border-app-border bg-app-control"}`}>
        {props.checked ? <Icon name="check" size={12} color="app-surface" /> : null}
      </View>
      {props.children ? <Text class="min-w-0 shrink text-xs leading-5 text-app-text">{props.children}</Text> : null}
    </BaseCheckbox>
  );
}
