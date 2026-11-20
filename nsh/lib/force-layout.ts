/** 力导向布局：节点互斥、连线牵引、整体向原点收拢。参数与原先图谱使用的布局一致。 */
export interface LayoutNode {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** 被拖住时固定在此处。 */
  fx?: number | null;
  fy?: number | null;
}
export interface LayoutLink {
  source: string;
  target: string;
}

const REPULSION = -180;
const LINK_DISTANCE = 90;
const GRAVITY = 0.04;
const ALPHA_DECAY = 0.0228;
const ALPHA_MIN = 0.001;
const VELOCITY_KEEP = 0.6;
/** 初始按向日葵螺旋排开，避免节点重叠在原点。 */
const INITIAL_RADIUS = 10;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export function createForceLayout<T extends { id: string }, L extends LayoutLink>(items: T[], links: L[]) {
  const nodes: (T & LayoutNode)[] = items.map((item, i) => {
    const radius = INITIAL_RADIUS * Math.sqrt(0.5 + i);
    return { ...item, x: radius * Math.cos(i * GOLDEN_ANGLE), y: radius * Math.sin(i * GOLDEN_ANGLE), vx: 0, vy: 0 };
  });
  const byId = new Map(nodes.map((node) => [node.id, node]));
  type Node = T & LayoutNode;
  // 端点不在节点表里的连线不参与布局。
  const edges = links.flatMap((link) => {
    const [source, target] = [byId.get(link.source), byId.get(link.target)];
    return source && target ? [{ link, source: source as Node, target: target as Node }] : [];
  });
  const degree = new Map<string, number>();
  for (const { source, target } of edges) for (const id of [source.id, target.id]) degree.set(id, (degree.get(id) ?? 0) + 1);
  let alpha = 1;

  /** 推进一步；返回布局是否仍在变化。 */
  const tick = () => {
    alpha += -alpha * ALPHA_DECAY;
    for (const { source, target } of edges) {
      const dx = target.x + target.vx - source.x - source.vx || 1e-6;
      const dy = target.y + target.vy - source.y - source.vy || 1e-6;
      const distance = Math.hypot(dx, dy);
      const [ds, dt] = [degree.get(source.id) ?? 1, degree.get(target.id) ?? 1];
      const pull = ((distance - LINK_DISTANCE) / distance) * alpha * (1 / Math.min(ds, dt));
      // 连接多的节点动得少。
      const bias = ds / (ds + dt);
      target.vx -= dx * pull * bias;
      target.vy -= dy * pull * bias;
      source.vx += dx * pull * (1 - bias);
      source.vy += dy * pull * (1 - bias);
    }
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const [a, b] = [nodes[i], nodes[j]];
        const dx = b.x - a.x || 1e-6;
        const dy = b.y - a.y || 1e-6;
        const push = (REPULSION * alpha) / Math.max(dx * dx + dy * dy, 1);
        a.vx += dx * push;
        a.vy += dy * push;
        b.vx -= dx * push;
        b.vy -= dy * push;
      }
    }
    let [cx, cy] = [0, 0];
    for (const node of nodes) {
      node.vx += -node.x * GRAVITY * alpha;
      node.vy += -node.y * GRAVITY * alpha;
      node.vx *= VELOCITY_KEEP;
      node.vy *= VELOCITY_KEEP;
      node.x = node.fx ?? node.x + node.vx;
      node.y = node.fy ?? node.y + node.vy;
      cx += node.x / nodes.length;
      cy += node.y / nodes.length;
    }
    for (const node of nodes) {
      node.x -= cx;
      node.y -= cy;
    }
    return alpha >= ALPHA_MIN;
  };
  return { nodes, edges, tick, reheat: () => (alpha = Math.max(alpha, 0.3)) };
}
