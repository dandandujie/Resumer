import { Text } from "nsh";

// 页面头部的三种文字：尺寸由设计契约约定（标题 26px / 650），各页面共用这一处。
// 行高写的是原界面在系统 WebKit 里实际得到的整数（1.3 倍的 33.8 取 33，1.6 倍的 20.8 取 20）：
// WebKit 把非整数行高向下取整，nsh 的文字块向上取整，照抄倍数会每行高出 1px。

/** 标题上方的小号分类标记（全大写英文）。 */
export function Eyebrow(props: { children: string }) {
  return <Text class="mb-[5px] text-[10px] font-semibold tracking-[1.2px] text-app-text-muted">{props.children}</Text>;
}

/** 页面标题。 */
export function PageTitle(props: { children: string }) {
  return <Text class="text-[26px] font-[650] leading-[33px] tracking-[-0.7px] text-app-text">{props.children}</Text>;
}

/** 标题下的一句说明。 */
export function PageDescription(props: { children: string }) {
  return <Text class="mt-2 text-[13px] leading-[20px] text-app-text-muted">{props.children}</Text>;
}

/** 面板标题（14px / 600，行高 21）。 */
export function PanelTitle(props: { children: string }) {
  return <Text class="text-sm leading-[21px] font-semibold tracking-[-0.15px] text-app-text">{props.children}</Text>;
}

/** 面板标题下的一句说明。 */
export function PanelDescription(props: { children: string }) {
  return <Text class="mt-[3px] text-xs leading-[19px] text-app-text-muted">{props.children}</Text>;
}
