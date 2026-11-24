import { createMotion, type Easing, type JSX, reduceMotion, View } from "nsh";

// 共享动效节奏（DESIGN.md“共享动效节奏”）：按下 80ms、状态变化 120ms、进入 160ms，同一条减速曲线。
// 只做短促的反馈与安静的进入：内容只淡入，小弹层最多上移 3px，关闭不等退场。系统要求减少动态效果时一律不动。

const CURVE: [number, number, number, number] = [0.2, 0.7, 0.3, 1];
const EASE = `ease-[cubic-bezier(${CURVE.join(",")})]`;
const ENTER_MS = 160;
const OVERLAY_MS = 120;
const RISE = 3;

/** 状态变化（悬停、选中、禁用）的过渡。 */
export const FEEDBACK = `transition duration-[120ms] ${EASE} motion-reduce:transition-none`;
/** 按钮按下时下沉 1px；接在 FEEDBACK 之后。 */
export const PRESS = "active:duration-[80ms] motion-safe:active:translate-y-px";

/** 程序发起的滚动定位（跳到大纲、露出正在编辑的条目）是否平滑：在发起时读取系统偏好，减少动态效果时立即到位。 */
export const smoothScroll = () => !reduceMotion();

/** 小弹层（菜单、浮层）的进入：class 接在弹层自己的类之后，starting 是第一帧的样子。此版 nsh 的下拉与日期弹层没有这个入口，不做进入动效。 */
export const POPUP_ENTER = {
  class: `transition duration-[${ENTER_MS}ms] ${EASE} motion-reduce:transition-none`,
  starting: `opacity-0 translate-y-[${RISE}px]`,
};

/** 出现时淡入一次的容器（页面、页签内容、新出现的卡片）。只动不透明度：位移会带着其中固定定位的内容一起跑。 */
export function Reveal(props: { class?: string; testID?: string; accessibilityLabel?: string; children?: JSX.Element }) {
  const enter = createMotion({ enter: { duration: ENTER_MS, easing: CURVE as Easing, keyframes: { opacity: [0.55, 1] } } });
  return (
    <View testID={props.testID} accessibilityLabel={props.accessibilityLabel} class={props.class} style={{ opacity: enter.opacity }}>
      {props.children}
    </View>
  );
}

/** 对话框的进入：面板淡入并上移 3px，遮罩淡入。每次打开时调用 play()；起始即为不可见，播放前不会先闪出一帧。 */
export function dialogEnter() {
  const panel = createMotion({ initial: { opacity: 0, translateY: RISE } });
  const veil = createMotion({ initial: { opacity: 0 } });
  return {
    panel: panel.style,
    veil: { opacity: veil.opacity },
    play() {
      void panel.play({ duration: ENTER_MS, easing: CURVE as Easing, keyframes: { opacity: [0, 1], translateY: [RISE, 0] } });
      void veil.play({ duration: OVERLAY_MS, easing: "easeOut", keyframes: { opacity: [0, 1] } });
    },
  };
}
