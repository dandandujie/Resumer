import { PanResponder, signal, Text, View } from "nsh";
import { t } from "nsh/i18n";
import { type Application, APPLICATION_STATUSES, type ApplicationStatus, isOverdue, nextInterview } from "../../stores/journal-store";
import type { ColorToken } from "../../ui/Icon";
import { formatDateTime, STATUS_KEY, statusTone } from "../journal/labels";

const COLUMN_WIDTH = 230;
const COLUMN_GAP = 12;
/** 移动超过这个距离才算拖动，否则是点按打开。 */
const DRAG_DISTANCE = 6;
const EMPTY_TONE: ColorToken = "app-text-muted";
const tj = (key: string, values?: Record<string, unknown>) => t(`journal.${key}`, values);

/** 投递看板：按状态分列，拖动卡片到另一列即改状态，点按打开详情。 */
export function ApplicationKanban(props: { applications: Application[]; onStatusChange: (id: string, status: ApplicationStatus) => void; onOpen: (id: string) => void }) {
  const drag = signal<{ id: string; dx: number; dy: number; target: ApplicationStatus } | null>(null);
  /** 列等宽等距：拖动的横向位移直接换算成跨过了几列。 */
  const targetOf = (from: ApplicationStatus, dx: number) => {
    const index = APPLICATION_STATUSES.indexOf(from) + Math.round(dx / (COLUMN_WIDTH + COLUMN_GAP));
    return APPLICATION_STATUSES[Math.max(0, Math.min(APPLICATION_STATUSES.length - 1, index))];
  };
  const handlersOf = (application: () => Application) =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderMove: (_, gesture) => {
        if (!drag() && Math.hypot(gesture.dx, gesture.dy) < DRAG_DISTANCE) return;
        drag.set({ id: application().id, dx: gesture.dx, dy: gesture.dy, target: targetOf(application().status, gesture.dx) });
      },
      onPanResponderRelease: () => {
        const ended = drag();
        drag.set(null);
        if (!ended) return props.onOpen(application().id);
        if (ended.target !== application().status) props.onStatusChange(ended.id, ended.target);
      },
      onPanResponderTerminate: () => drag.set(null),
    }).panHandlers;

  return (
    <View class="flex-row" style={{ gap: COLUMN_GAP }}>
      <Each of={APPLICATION_STATUSES}>
        {(status) => {
          const items = () => props.applications.filter((item) => item.status === status());
          const countTone = (): ColorToken => (items().length ? statusTone(status()) : EMPTY_TONE);
          return (
            <View class="min-h-[300px] rounded-[10px] bg-app-surface-muted p-2" classList={{ "outline-2 -outline-offset-2 outline-app-accent": drag()?.target === status() }} style={{ width: COLUMN_WIDTH }}>
              <View class="flex-row items-center justify-between px-2 py-2">
                <Text class="text-xs font-semibold text-app-text">{tj(STATUS_KEY[status()])}</Text>
                <Text class={`text-[11px] tabular-nums text-${countTone()}`}>{String(items().length)}</Text>
              </View>
              <View class="gap-2">
                <Each of={items()} key={(item) => item.id}>
                  {(application) => {
                    const next = () => nextInterview(application());
                    const moving = () => (drag()?.id === application().id ? drag() : null);
                    return (
                      <View
                        {...handlersOf(application)}
                        testID={`kanban-${application().id}`}
                        role="button"
                        accessibilityLabel={application().company || tj("kanbanNoCompany")}
                        class="rounded-lg border border-app-border bg-app-surface p-3.5 hover:border-app-text-muted"
                        classList={{ "opacity-50": !!moving() }}
                        style={{ transform: [{ translateX: moving()?.dx ?? 0 }, { translateY: moving()?.dy ?? 0 }], zIndex: moving() ? 1 : 0 }}
                      >
                        <Text class="truncate text-xs font-semibold text-app-text">{application().company || tj("kanbanNoCompany")}</Text>
                        <Text class="mt-1 truncate text-[11px] text-app-text-muted">{application().role || tj("kanbanNoRole")}</Text>
                        <Text class="mt-2 text-[11px] text-app-text-muted">{application().appliedDate || tj("kanbanNoDate")}</Text>
                        <If when={next()}>
                          <View class="mt-2 border-t border-app-border pt-2">
                            <Text class="text-[11px] leading-relaxed font-medium text-app-text-secondary">{`${next()?.round || tj("stageInterview")} · ${formatDateTime(next()?.scheduledAt)}`}</Text>
                            {next()?.location ? <Text class="text-[11px] leading-relaxed text-app-text-secondary">{next()!.location!}</Text> : null}
                          </View>
                        </If>
                        <If when={!next() && application().nextFollowUp}>
                          <Text class={`mt-2 border-t border-app-border pt-2 text-[11px] ${isOverdue(application()) ? "text-app-status-danger" : "text-app-text-muted"}`}>{tj("kanbanFollowUp", { date: application().nextFollowUp })}</Text>
                        </If>
                      </View>
                    );
                  }}
                </Each>
              </View>
            </View>
          );
        }}
      </Each>
    </View>
  );
}
