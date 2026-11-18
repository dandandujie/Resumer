import { Image, token } from "nsh";
import type { Tokens } from "nsh";
import { icons } from "./icons";

export type IconName = keyof typeof icons;
export type ColorToken = { [K in keyof Tokens]: Tokens[K] extends string ? K : never }[keyof Tokens];

/** 单色线性图标，颜色取语义色 token，随浅深色切换。 */
export function Icon(props: { name: IconName; size?: number; color?: ColorToken }) {
  return (
    <Image
      src={icons[props.name]}
      style={{ width: props.size ?? 16, height: props.size ?? 16, flexShrink: 0, tintColor: token(props.color ?? "app-text-secondary") }}
    />
  );
}
