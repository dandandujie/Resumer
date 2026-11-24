import { type JSX, Text, View } from "nsh";
import { Button as BaseButton, Checkbox as BaseCheckbox, Popover as BasePopover, Slider as BaseSlider, Switch as BaseSwitch } from "nsh/base";
import { cn } from "../lib/utils";
import { type ColorToken, Icon, type IconName } from "./Icon";
import { FEEDBACK, POPUP_ENTER } from "./Motion";

/** 开关：36×20 轨道，16 圆钮。 */
export function Switch(props: { checked: boolean; label: string; disabled?: boolean; testID?: string; onChange: (checked: boolean) => void }) {
  return (
    <BaseSwitch
      testID={props.testID}
      checked={props.checked}
      disabled={props.disabled}
      accessibilityLabel={props.label}
      onChange={({ checked }) => props.onChange(checked)}
      trackClass={`h-5 w-9 shrink-0 justify-center rounded-full bg-app-border p-0.5 checked:bg-app-accent disabled:opacity-50 ${FEEDBACK}`}
      thumbClass="size-4 rounded-full bg-white shadow-sm transition-transform duration-[160ms] checked:translate-x-4 motion-reduce:transition-none"
    />
  );
}

/**
 * 滑杆：6px 轨道，16px 圆钮。onCommit 在松手时触发一次。
 * 圆钮始终留在轨道以内（与原滑杆一致）：取值映射在两端各缩进半个圆钮（8px）的一段上，
 * 看得见的轨道单独画满整宽，已选的一段向左补足缩进的 8px。
 */
export function Slider(props: {
  value: number;
  min: number;
  max: number;
  step: number;
  label: string;
  disabled?: boolean;
  class?: string;
  onChange: (value: number) => void;
  onCommit?: () => void;
}) {
  return (
    <View class={cn("h-5 w-full justify-center", props.disabled ? "opacity-50" : "", props.class)}>
      <View class="absolute inset-x-0 top-[7px] h-1.5 rounded-full bg-app-border" />
      <BaseSlider
        disabled={props.disabled}
        value={props.value}
        min={props.min}
        max={props.max}
        step={props.step}
        accessibilityLabel={props.label}
        onChange={({ value }) => props.onChange(value as number)}
        onChangeEnd={() => props.onCommit?.()}
        class="h-5 justify-center"
        trackClass="h-5 justify-center px-2"
        indicatorClass="h-1.5"
        rangeClass="-ml-2 rounded-full bg-app-accent"
        thumbClass="size-4 rounded-full border border-black/12 bg-white shadow-sm hover:shadow-md focus:outline-2 focus:outline-app-accent"
      />
    </View>
  );
}

/** 等宽页签：一排互斥选项，选中项为浮起的圆角块。 */
export function Tabs<T extends string>(props: {
  label: string;
  value: T;
  options: { value: T; label: string; icon?: IconName }[];
  onChange: (value: T) => void;
}): JSX.Element {
  return (
    <View accessibilityLabel={props.label} class="h-9 w-full flex-row items-center rounded-(--radius-control) bg-app-text/6 p-[3px]">
      <Each of={props.options} key={(option) => option.value}>
        {(option) => (
          <BaseButton
            selected={props.value === option().value}
            onPress={() => props.onChange(option().value)}
            class={`h-[29px] flex-1 flex-row items-center justify-center gap-1.5 rounded-md px-2 selected:bg-app-control selected:shadow-sm focus:outline-2 focus:outline-app-accent ${FEEDBACK}`}
          >
            {option().icon ? <Icon name={option().icon!} size={14} color={props.value === option().value ? "app-text" : "app-text-muted"} /> : null}
            <Text class={`text-xs font-medium ${props.value === option().value ? "text-app-text" : "text-app-text-muted"}`}>{option().label}</Text>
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
      popupClass={cn("rounded-(--radius-control) border border-app-border bg-popover p-1 shadow-[0_8px_24px_#0000001a]", POPUP_ENTER.class, props.class)}
      popupStartingClass={POPUP_ENTER.starting}
    >
      {props.children}
    </BasePopover>
  );
}

// 三角的大小与位置取自原界面在系统 WebKit 里的实测（details 的标记在那里很小）：三角离左缘 1.5，文字离左缘 9.5（14px 字时 12.5）。
const DISCLOSURE_SIZES = { xs: { text: "text-xs", marker: 3.5, gap: "gap-[4.5px]" }, sm: { text: "text-sm", marker: 4, gap: "gap-[7px]" } };

/**
 * 可折叠内容：标题前一个实心小三角，点按展开或收起，本身无外框（原生 details 的形态）。
 * 外框、底色与留白由 class 给出；contentClass 是展开内容与标题、内容之间的间距。
 */
export function Disclosure(props: {
  title: string;
  open: boolean;
  /** 标题与三角的颜色，默认次要灰。 */
  tone?: ColorToken;
  size?: keyof typeof DISCLOSURE_SIZES;
  class?: string;
  /** 标题的字重、行高等。 */
  titleClass?: string;
  contentClass?: string;
  children?: JSX.Element;
  onToggle: () => void;
}) {
  const tone = (): ColorToken => props.tone ?? "app-text-muted";
  const size = () => DISCLOSURE_SIZES[props.size ?? "xs"];
  return (
    <View class={props.class}>
      <BaseButton accessibilityLabel={props.title} onPress={props.onToggle} class={`flex-row items-center pl-[1.5px] ${size().gap} focus:outline-2 focus:outline-offset-[3px] focus:outline-app-accent`}>
        <View style={{ transform: [{ rotate: props.open ? "90deg" : "0deg" }] }}>
          <Icon name="disclosureMarker" size={size().marker} color={tone()} />
        </View>
        <Text class={cn(`min-w-0 shrink ${size().text} text-${tone()}`, props.titleClass)}>{props.title}</Text>
      </BaseButton>
      <If when={props.open}>
        <View class={props.contentClass ?? "mt-3 gap-3"}>{props.children}</View>
      </If>
    </View>
  );
}

/**
 * 复选框：12px 方框（系统 WebKit 里原生复选框的大小）加可选的文字，选中为强调色；文字不给时必须给 label 作为无障碍名称。
 * 默认是一行短文字，方框与它居中对齐；multiline 用于成段的说明，行距放宽，方框对齐首行。
 */
export function Checkbox(props: { checked: boolean; children?: string; label?: string; disabled?: boolean; multiline?: boolean; class?: string; onChange: (checked: boolean) => void }) {
  return (
    <BaseCheckbox
      checked={props.checked}
      disabled={props.disabled}
      accessibilityLabel={props.label ?? props.children}
      onChange={({ checked }) => props.onChange(checked)}
      class={cn("flex-row gap-2 disabled:opacity-50 focus:outline-2 focus:outline-offset-[3px] focus:outline-app-accent", props.multiline ? "items-start" : "items-center", props.class)}
      indicatorClass={cn("size-3 shrink-0 items-center justify-center rounded-[3px] border border-app-text-muted bg-app-surface checked:border-app-accent checked:bg-app-accent", props.multiline ? "mt-1.5" : "")}
      indicator={props.checked ? <Icon name="check" size={9} color="app-inverse" /> : undefined}
    >
      {props.children ? <Text class={`min-w-0 shrink text-xs text-app-text ${props.multiline ? "leading-6" : "leading-4"}`}>{props.children}</Text> : null}
    </BaseCheckbox>
  );
}
