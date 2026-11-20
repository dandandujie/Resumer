import { Canvas, cleanup, PanResponder, signal, Text, token, View } from "nsh";
import { createForceLayout } from "../../lib/force-layout";
import type { GraphLinkDatum, GraphNodeDatum } from "../../lib/knowledge-graph";
import { Button } from "../../ui/Button";

// 节点按类别着色：这是图谱内容的分类色，不是应用界面的语义色。
const COLORS: Record<string, string> = {
  skill: "#d06b3c",
  sop: "#4e7b8e",
  company: "#d19a38",
  role: "#7b6ba8",
  source: "#8A7658",
  application: "#c45454",
  resume: "#3d7890",
  interview: "#a47747",
};
const DEFAULT_COLOR = "#77716b";
const LINK_COLOR = "#a99b88";
const SOURCE_LINK_COLOR = "#d4b26a";
const MIN_SCALE = 0.45;
const MAX_SCALE = 2.8;
const ZOOM_STEP = 1.2;
/** 放大到这个倍数以上时显示全部节点的名称。 */
const LABEL_SCALE = 1.25;
const HIT_RADIUS = 12;
const CLICK_DISTANCE = 4;
const FRAME_MS = 16;
const idOf = (end: string | GraphNodeDatum) => (typeof end === "string" ? end : end.id);

/** 关系图谱：力导向布局，可拖动节点、平移与缩放；每组数据新建一个实例。 */
export function KnowledgeGraph(props: { nodes: GraphNodeDatum[]; edges: GraphLinkDatum[]; onNodeClick?: (node: GraphNodeDatum) => void }) {
  const layout = createForceLayout(props.nodes, props.edges.map((edge) => ({ source: idOf(edge.source), target: idOf(edge.target), type: edge.type })));
  const frame = signal(0);
  const view = signal({ scale: 1, x: 0, y: 0 });
  const hovered = signal<string | null>(null);
  let size = { width: 0, height: 0 };
  let timer: ReturnType<typeof setInterval> | undefined;
  const run = () => {
    timer ??= setInterval(() => {
      if (!layout.tick()) {
        clearInterval(timer);
        timer = undefined;
      }
      frame.update((value) => value + 1);
    }, FRAME_MS);
  };
  run();
  cleanup(() => clearInterval(timer));

  const toGraph = (point: { x: number; y: number }) => ({ x: (point.x - size.width / 2 - view().x) / view().scale, y: (point.y - size.height / 2 - view().y) / view().scale });
  const locate = (point: { x: number; y: number }) => {
    const { x, y } = toGraph(point);
    return layout.nodes.find((node) => Math.hypot(node.x - x, node.y - y) < HIT_RADIUS / view().scale) ?? null;
  };
  let drag: { node: (typeof layout.nodes)[number] | null; start: { x: number; y: number }; origin: { x: number; y: number } } | null = null;
  let pressed = { x: 0, y: 0 };
  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: () => {
      const node = locate(pressed);
      drag = { node, start: pressed, origin: node ? { x: node.x, y: node.y } : { x: view().x, y: view().y } };
    },
    onPanResponderMove: (_, gesture) => {
      if (!drag) return;
      if (drag.node) {
        drag.node.fx = drag.origin.x + gesture.dx / view().scale;
        drag.node.fy = drag.origin.y + gesture.dy / view().scale;
        layout.reheat();
        run();
      } else view.update((value) => ({ ...value, x: drag!.origin.x + gesture.dx, y: drag!.origin.y + gesture.dy }));
    },
    onPanResponderRelease: (_, gesture) => {
      const ended = drag;
      drag = null;
      if (!ended?.node) return;
      ended.node.fx = ended.node.fy = null;
      if (Math.hypot(gesture.dx, gesture.dy) < CLICK_DISTANCE) props.onNodeClick?.(ended.node);
    },
    onPanResponderTerminate: () => (drag = null),
  }).panHandlers;
  const zoom = (factor: number) => view.update((value) => ({ ...value, scale: Math.max(MIN_SCALE, Math.min(MAX_SCALE, value.scale * factor)) }));

  return (
    <View testID="knowledge-graph" class="min-h-[520px] flex-1 overflow-hidden rounded-2xl border border-app-border bg-app-surface-muted">
      <Canvas
        {...pan}
        class="min-h-[520px] flex-1"
        onPressDown={(event) => (pressed = event.position)}
        onMouseMove={(event) => hovered.set(locate(event.position)?.id ?? null)}
        onMouseLeave={() => hovered.set(null)}
        draw={(cx, canvas) => {
          frame();
          size = canvas;
          const { scale, x, y } = view();
          const focus = hovered();
          const linked = new Set<string>();
          if (focus) for (const { source, target } of layout.edges) if (source.id === focus) linked.add(target.id); else if (target.id === focus) linked.add(source.id);
          cx.save();
          cx.translate(canvas.width / 2 + x, canvas.height / 2 + y);
          cx.scale(scale, scale);
          for (const { source, target, link } of layout.edges) {
            cx.globalAlpha = !focus || source.id === focus || target.id === focus ? 0.52 : 0.1;
            cx.strokeStyle = link.type === "wikilink" ? LINK_COLOR : SOURCE_LINK_COLOR;
            cx.lineWidth = link.type === "source" ? 1.8 : 1;
            cx.beginPath();
            cx.moveTo(source.x, source.y);
            cx.lineTo(target.x, target.y);
            cx.stroke();
          }
          for (const node of layout.nodes) {
            cx.globalAlpha = !focus || node.id === focus || linked.has(node.id) ? 1 : 0.18;
            cx.fillStyle = COLORS[node.type] || DEFAULT_COLOR;
            cx.beginPath();
            cx.arc(node.x, node.y, node.id === focus ? 8 : 5, 0, Math.PI * 2);
            cx.fill();
            if (node.id !== focus && scale <= LABEL_SCALE) continue;
            cx.fillStyle = token("app-text");
            cx.font = "11px system-ui, sans-serif";
            cx.fillText(node.title || node.id, node.x + 9, node.y + 4);
          }
          cx.restore();
        }}
      />
      <Text class="pointer-events-none absolute top-4 left-4 text-[11px] text-app-text-muted">拖动节点定位 · 空白处平移 · 右上角缩放</Text>
      <View class="absolute top-3 right-3 flex-row gap-1">
        <Button variant="ghost" size="icon-xs" icon="zoomOut" label="缩小图谱" disabled={view().scale <= MIN_SCALE} onPress={() => zoom(1 / ZOOM_STEP)} />
        <Button variant="ghost" size="icon-xs" icon="zoomIn" label="放大图谱" disabled={view().scale >= MAX_SCALE} onPress={() => zoom(ZOOM_STEP)} />
      </View>
    </View>
  );
}
