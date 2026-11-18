import { Overlay, signal, Text } from "nsh";
import { Toast, type ToastEntry, ToastManager, ToastStack } from "nsh/base";
import { Icon, type IconName } from "./Icon";

type Kind = "success" | "error" | "info";
/** 轻提示停留时长。 */
const DURATION_MS = 4000;
/** 生命周期推进间隔。 */
const TICK_MS = 50;
const VISIBLE_LIMIT = 3;

const manager = new ToastManager();
const shown = signal<ToastEntry[]>([]);
let ticking: ReturnType<typeof setInterval> | undefined;
let count = 0;

function tick() {
  if (manager.advance(false).changed) shown.set(manager.visible(VISIBLE_LIMIT));
  if (manager.isEmpty() && ticking !== undefined) {
    clearInterval(ticking);
    ticking = undefined;
  }
}

function push(kind: Kind, message: string) {
  manager.push(`toast-${++count}`, { kind, message }, { timeout: DURATION_MS });
  shown.set(manager.visible(VISIBLE_LIMIT));
  ticking ??= setInterval(tick, TICK_MS);
}

/** 轻提示：成功、失败与一般信息。 */
export const toast = {
  success: (message: string) => push("success", message),
  error: (message: string) => push("error", message),
  info: (message: string) => push("info", message),
};

const ICONS: Record<Kind, { name: IconName; color: "app-status-success" | "app-status-danger" | "app-text-muted" }> = {
  success: { name: "check", color: "app-status-success" },
  error: { name: "circleAlert", color: "app-status-danger" },
  info: { name: "sparkles", color: "app-text-muted" },
};

/** 轻提示的显示位置：窗口右下角。整个应用放一个。 */
export function Toaster() {
  return (
    <Overlay style={{ pointerEvents: "box-none", right: 0, bottom: 0, padding: 14, alignItems: "flex-end" }}>
      <ToastStack placement="bottomRight" style={{ width: 280, maxWidth: "100%" }}>
        <Each of={shown()} key={(entry: ToastEntry) => entry.id}>
          {(entry) => {
            const value = () => entry().value as { kind: Kind; message: string };
            return (
              <Toast
                transitionStatus={entry().status}
                accessibilityLabel={value().message}
                onDismissRequest={() => manager.dismiss(entry().id)}
                class="flex-row items-center gap-1.5 rounded-(--radius-control) border border-app-border bg-app-surface px-2.5 py-[7px] shadow-lg transition-all duration-[160ms]"
                startingClass="opacity-0 translate-y-[3px]"
                endingClass="opacity-0"
              >
                <Icon name={ICONS[value().kind].name} size={14} color={ICONS[value().kind].color} />
                <Text class="min-w-0 flex-1 text-xs text-app-text">{value().message}</Text>
              </Toast>
            );
          }}
        </Each>
      </ToastStack>
    </Overlay>
  );
}
