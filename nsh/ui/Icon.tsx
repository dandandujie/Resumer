import { Image, token } from "nsh";
import type { Tokens } from "nsh";
import { icons } from "./icons";

export type IconName = keyof typeof icons;
export type ColorToken = { [K in keyof Tokens]: Tokens[K] extends string ? K : never }[keyof Tokens];

/** 单色线性图标，颜色取语义色 token，随浅深色切换。加载图标（loaderCircle）始终旋转，减少动态效果时静止。 */
export function Icon(props: { name: IconName; size?: number; color?: ColorToken }) {
  return (
    <Image
      src={icons[props.name]}
      class={props.name === "loaderCircle" ? "animate-spin motion-reduce:animate-none" : undefined}
      style={{ width: props.size ?? 16, height: props.size ?? 16, flexShrink: 0, tintColor: token(props.color ?? "app-text-secondary") }}
    />
  );
}
