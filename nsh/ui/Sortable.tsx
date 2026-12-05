import { type Bounds, type JSX, PanResponder, signal, type TouchProps, View } from "nsh";
import { cn } from "../lib/utils";

/** 指针移动超过这个距离才算拖动，避免点按被当成拖动。 */
const DRAG_DISTANCE = 6;

/** 拖柄要展开到的属性。 */
export type SortHandle = TouchProps;

/**
 * 可拖动排序的一组条目（纵向列表或自动换行的标签）。拖柄由调用方放置：
 * 把 children 收到的 handle 展开到拖柄的 View 上。松手时落在哪个条目上，就移动到它的位置。
 */
export function Sortable<T>(props: {
  items: T[];
  /** 行的身份；字符串列表这类就地编辑的内容用 "index"。 */
  itemKey?: "index" | ((item: T, index: number) => unknown);
  class?: string;
  itemClass?: string;
  onMove: (from: number, to: number) => void;
  children: (item: () => T, index: () => number, handle: SortHandle) => JSX.Element;
}) {
  const bounds = new Map<number, Bounds>();
  const drag = signal<{ index: number; dx: number; dy: number; over: number | null } | null>(null);

  /** 被拖条目的中心落在哪个条目的范围内。 */
  const targetOf = (index: number, dx: number, dy: number): number | null => {
    const own = bounds.get(index);
    if (!own) return null;
    const x = own.origin.x + own.size.width / 2 + dx;
    const y = own.origin.y + own.size.height / 2 + dy;
    for (const [other, { origin, size }] of bounds) {
      if (other !== index && x >= origin.x && x <= origin.x + size.width && y >= origin.y && y <= origin.y + size.height) return other;
    }
    return null;
  };

  const handleOf = (index: () => number): SortHandle =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderMove: (_, gesture) => {
        if (!drag() && Math.hypot(gesture.dx, gesture.dy) < DRAG_DISTANCE) return;
        drag.set({ index: index(), dx: gesture.dx, dy: gesture.dy, over: targetOf(index(), gesture.dx, gesture.dy) });
      },
      onPanResponderRelease: () => {
        const ended = drag();
        drag.set(null);
        if (ended && ended.over !== null) props.onMove(ended.index, ended.over);
      },
      onPanResponderTerminate: () => drag.set(null),
    }).panHandlers;

  return (
    <View class={cn("min-w-0", props.class)}>
      <Each of={props.items} key={props.itemKey}>
        {(item, index) => (
          <View
            onLayout={({ bounds: box }) => bounds.set(index(), box)}
            class={cn("min-w-0 max-w-full", props.itemClass)}
            classList={{ "opacity-50": drag()?.index === index(), "rounded-md outline-2 outline-app-accent": drag()?.over === index() }}
            style={
              drag()?.index === index() ? { zIndex: 10, transform: [{ translateX: drag()!.dx }, { translateY: drag()!.dy }] } : { zIndex: 0, transform: [] }
            }
          >
            {props.children(item, index, handleOf(index))}
          </View>
        )}
      </Each>
    </View>
  );
}
