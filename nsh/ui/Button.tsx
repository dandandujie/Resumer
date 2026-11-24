import { type JSX, Text, View } from "nsh";
import { Button as BaseButton, Tooltip } from "nsh/base";
import { cn } from "../lib/utils";
import { type ColorToken, Icon, type IconName } from "./Icon";
import { FEEDBACK, PRESS } from "./Motion";

export type ButtonVariant = "default" | "outline" | "primary" | "secondary" | "ghost" | "selected" | "destructive";
export type ButtonSize = "default" | "sm" | "xs" | "icon-sm" | "icon-xs";

// 各状态与原 workspace.css 的 [data-ui-button] 规则一一对应：常态、悬停、按下。
const VARIANTS: Record<ButtonVariant, { box: string; text: ColorToken }> = {
  default: { box: "border border-app-border bg-app-control hover:border-app-text-muted/40 hover:bg-app-hover/40 active:bg-app-hover", text: "app-text-secondary" },
  outline: { box: "border border-app-border bg-app-control hover:border-app-text-muted/40 hover:bg-app-hover/40 active:bg-app-hover", text: "app-text-secondary" },
  primary: { box: "border border-transparent bg-app-text hover:bg-app-text-secondary active:bg-app-text", text: "app-surface" },
  secondary: { box: "border border-transparent bg-app-selection hover:bg-app-hover active:bg-app-hover", text: "app-text" },
  ghost: { box: "hover:bg-app-hover active:bg-app-hover", text: "app-text-secondary" },
  selected: { box: "border border-transparent bg-app-accent-soft active:bg-app-hover", text: "app-text" },
  destructive: { box: "bg-destructive hover:bg-destructive/90 active:bg-destructive/80", text: "app-inverse" },
};

// pad 为纯文字时的左右留白，iconPad 为带图标时的（图标自带视觉留白，收窄一档）。
const SIZES: Record<ButtonSize, { box: string; pad: string; iconPad: string; icon: number }> = {
  default: { box: "h-9 gap-2", pad: "px-4", iconPad: "px-3", icon: 16 },
  sm: { box: "h-8 gap-1.5", pad: "px-3", iconPad: "px-2.5", icon: 16 },
  xs: { box: "h-6 gap-1", pad: "px-2", iconPad: "px-1.5", icon: 12 },
  "icon-sm": { box: "size-8", pad: "", iconPad: "", icon: 16 },
  "icon-xs": { box: "size-6", pad: "", iconPad: "", icon: 12 },
};

export const tooltip = (label: string | undefined) =>
  label ? (
    // 提示停留 300ms 后出现，避免指针掠过工具栏时连续闪烁。
    <Tooltip delay={300} class={`rounded-md bg-app-text px-2 py-1 ${FEEDBACK}`} startingClass="opacity-55">
      <Text class="text-[11px] text-app-surface">{label}</Text>
    </Tooltip>
  ) : undefined;

/** 应用内唯一的按钮：图标在前、文字在后；只有图标时必须给 label 作为无障碍名称与提示。 */
export function Button(props: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: IconName;
  trailingIcon?: IconName;
  /** 无文字时的名称，同时作为悬停提示。 */
  label?: string;
  children?: string;
  disabled?: boolean;
  class?: string;
  testID?: string;
  onPress?: () => void;
}) {
  const variant = () => VARIANTS[props.variant ?? "default"];
  const size = () => SIZES[props.size ?? "default"];
  return (
    <BaseButton
      testID={props.testID}
      disabled={props.disabled}
      accessibilityLabel={props.label ?? props.children}
      tooltip={tooltip(props.label)}
      onPress={props.onPress}
      class={cn(
        "shrink-0 flex-row items-center justify-center rounded-(--radius-control) focus:outline-2 focus:outline-offset-[3px] focus:outline-app-accent disabled:opacity-[0.42]",
        FEEDBACK,
        PRESS,
        variant().box,
        size().box,
        props.icon || props.trailingIcon ? size().iconPad : size().pad,
        props.class,
      )}
    >
      {props.icon ? <Icon name={props.icon} size={size().icon} color={variant().text} /> : null}
      {props.children ? <Text class={`text-xs font-medium text-${variant().text}`}>{props.children}</Text> : null}
      {props.trailingIcon ? <Icon name={props.trailingIcon} size={size().icon} color={variant().text} /> : null}
    </BaseButton>
  );
}

/** 行内文字操作（强调色，悬停下划线）。 */
export function TextAction(props: { children: string; icon?: IconName; trailingIcon?: IconName; testID?: string; onPress: () => void }) {
  return (
    <BaseButton testID={props.testID} onPress={props.onPress} class="group flex-row items-center gap-[5px] focus:outline-2 focus:outline-offset-[3px] focus:outline-app-accent">
      {props.icon ? <Icon name={props.icon} size={14} color="app-accent" /> : null}
      <Text class="text-[11px] font-medium text-app-accent underline-offset-[3px] group-hover:underline">{props.children}</Text>
      {props.trailingIcon ? <Icon name={props.trailingIcon} size={12} color="app-accent" /> : null}
    </BaseButton>
  );
}

/** 分段切换：一组互斥选项，选中项浮起。 */
export function Segments<T extends string>(props: {
  label: string;
  value: T;
  options: { value: T; label?: string; icon?: IconName; title?: string }[];
  /** 占满所在行，各项等宽。 */
  fill?: boolean;
  /** 文字用 16 的行高、整体矮 1px（投递详情的页签，原界面那一处如此）。 */
  tight?: boolean;
  onChange: (value: T) => void;
}): JSX.Element {
  return (
    <View accessibilityLabel={props.label} class={cn("flex-row items-center gap-0.5 rounded-(--radius-control) bg-app-text/6 p-[3px]", props.fill ? "min-w-0 flex-1" : "self-start")}>
      <Each of={props.options} key={(option) => option.value}>
        {(option) => (
          <BaseButton
            selected={props.value === option().value}
            accessibilityLabel={option().label ?? option().title}
            tooltip={tooltip(option().title)}
            onPress={() => props.onChange(option().value)}
            class={cn(
              "min-h-[25px] flex-row items-center justify-center gap-[5px] rounded-md px-2.5 py-1 hover:bg-app-control/35 selected:bg-app-control selected:shadow-xs focus:outline-2 focus:outline-app-accent",
              FEEDBACK,
              props.fill ? "flex-1" : "",
            )}
          >
            {option().icon ? <Icon name={option().icon!} size={14} color={props.value === option().value ? "app-text" : "app-text-muted"} /> : null}
            {option().label ? (
              <Text class={`text-xs ${props.tight ? "" : "leading-[18px]"} ${props.value === option().value ? "text-app-text" : "text-app-text-muted"}`}>{option().label}</Text>
            ) : null}
          </BaseButton>
        )}
      </Each>
    </View>
  );
}
