import { Text } from "nsh";

// 页面头部的三种文字：尺寸由设计契约约定（标题 26px / 650），各页面共用这一处。

/** 标题上方的小号分类标记（全大写英文）。 */
export function Eyebrow(props: { children: string }) {
  return <Text class="mb-[5px] text-[10px] font-semibold tracking-[1.2px] text-app-text-muted">{props.children}</Text>;
}

/** 页面标题。 */
export function PageTitle(props: { children: string }) {
  return <Text class="text-[26px] leading-[1.3] font-[650] tracking-[-0.7px] text-app-text">{props.children}</Text>;
}

/** 标题下的一句说明。 */
export function PageDescription(props: { children: string }) {
  return <Text class="mt-2 text-[13px] leading-[1.6] text-app-text-muted">{props.children}</Text>;
}
