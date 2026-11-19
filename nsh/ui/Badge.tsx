import { Canvas, Text, token, View } from "nsh";
import { cn } from "../lib/utils";
import type { ColorToken } from "./Icon";

export type BadgeTone = "secondary" | "accent" | "danger" | "warning" | "info";
const TONES: Record<BadgeTone, { box: string; text: string }> = {
  secondary: { box: "bg-app-selection", text: "text-app-text" },
  accent: { box: "bg-app-accent", text: "text-app-inverse" },
  danger: { box: "border border-app-status-danger/30 bg-app-status-danger/10", text: "text-app-status-danger" },
  warning: { box: "border border-app-status-warning/30 bg-app-status-warning/10", text: "text-app-status-warning" },
  info: { box: "border border-app-accent/30 bg-app-accent-soft", text: "text-app-accent" },
};

/** 胶囊标记：状态、计数与分类。 */
export function Badge(props: { children: string; tone?: BadgeTone; class?: string }) {
  const tone = () => TONES[props.tone ?? "secondary"];
  return (
    <View class={cn("shrink-0 items-center justify-center rounded-full px-2 py-0.5", tone().box, props.class)}>
      <Text class={`text-xs font-medium ${tone().text}`}>{props.children}</Text>
    </View>
  );
}

/** 低分与中分的分界：低于 LOW 为危险色，不高于 MID 为警示色。 */
const SCORE_LOW = 40;
const SCORE_MID = 70;
export const scoreTone = (score: number): ColorToken => (score < SCORE_LOW ? "app-status-danger" : score <= SCORE_MID ? "app-status-warning" : "app-text-secondary");

/** 百分制得分圆环；sm 用于列表行内。 */
export function ScoreCircle(props: { score: number; label?: string; size?: "sm" | "lg" }) {
  const small = () => props.size === "sm";
  const box = () => (small() ? 40 : 96);
  const stroke = () => (small() ? 3 : 7.68);
  return (
    <View class="items-center gap-1">
      <View class="items-center justify-center" style={{ width: box(), height: box() }}>
        <Canvas
          style={{ position: "absolute", width: box(), height: box() }}
          draw={(cx, size) => {
            const center = size.width / 2;
            const radius = size.width * 0.4;
            cx.lineWidth = stroke();
            cx.lineCap = "round";
            cx.strokeStyle = token("app-border");
            cx.beginPath();
            cx.arc(center, center, radius, 0, Math.PI * 2);
            cx.stroke();
            if (props.score <= 0) return;
            cx.strokeStyle = token(scoreTone(props.score));
            cx.beginPath();
            cx.arc(center, center, radius, -Math.PI / 2, -Math.PI / 2 + (Math.min(props.score, 100) / 100) * Math.PI * 2);
            cx.stroke();
          }}
        />
        <Text class={`font-bold text-${scoreTone(props.score)} ${small() ? "text-xs" : "text-2xl"}`}>{String(props.score)}</Text>
      </View>
      {!small() && props.label ? <Text class="text-xs font-medium text-app-text-muted">{props.label}</Text> : null}
    </View>
  );
}
