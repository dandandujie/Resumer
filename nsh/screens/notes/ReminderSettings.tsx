import { cleanup, effect, signal, Text, View } from "nsh";
import { TimeField } from "nsh/base";
import { listen } from "../../lib/native";
import * as api from "../../lib/note-reminder-api";
import { Button } from "../../ui/Button";
import { Popover, Switch } from "../../ui/Controls";
import { showDesktopNote } from "./desktop-note";

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];
const message = (cause: unknown) => String((cause as Error)?.message || cause);

/** 桌面提醒设置：到点在桌面打开随手记小窗。 */
export function ReminderSettings() {
  const open = signal(false);
  const saved = signal<api.NoteReminderState | null>(null);
  const draft = signal<api.NoteReminderConfig | null>(null);
  const busy = signal(false);
  const error = signal("");
  const load = (resetDraft: boolean) =>
    api.getNoteReminder().then(
      (value) => {
        saved.set(value);
        if (resetDraft) draft.set(value.config);
      },
      (cause) => error.set(message(cause)),
    );
  // 每次打开都从已保存的配置开始编辑。
  effect(() => {
    open();
    void load(true);
  });
  let unlisten: (() => void) | undefined;
  void listen("note-reminder-changed", () => void load(false)).then((stop) => (unlisten = stop));
  cleanup(() => unlisten?.());

  const save = async () => {
    const config = draft();
    if (!config || busy()) return;
    busy.set(true);
    error.set("");
    try {
      await api.setNoteReminder(config);
      saved.set({ config, lastError: null });
      open.set(false);
    } catch (cause) {
      error.set(message(cause));
    } finally {
      busy.set(false);
    }
  };
  const toggleDay = (day: number) => draft.update((config) => config && { ...config, weekdays: config.weekdays.includes(day) ? config.weekdays.filter((n) => n !== day) : [...config.weekdays, day] });
  const problem = () => error() || saved()?.lastError;

  return (
    <Popover
      open={open()}
      onOpenChange={(value) => !busy() && open.set(value)}
      align="end"
      class="w-80 gap-4 p-4"
      trigger={
        <Button testID="reminder-settings" variant="ghost" size="sm" icon="bell" label="桌面提醒设置">
          {`${saved()?.config.enabled ? `${saved()!.config.time} 提醒` : "桌面提醒"}${problem() ? " · 需查看" : ""}`}
        </Button>
      }
    >
      <View>
        <Text class="text-sm font-medium text-app-text">留一点时间，随口记几句</Text>
        <Text class="mt-1 text-xs leading-5 text-app-text-muted">到点在桌面打开小窗，无需进入主界面。</Text>
      </View>
      <If when={draft()}>
        {(config) => (
          <>
            <View class="flex-row items-center justify-between gap-3">
              <Text class="text-xs text-app-text">定时提醒</Text>
              <Switch label="定时提醒" checked={config().enabled} disabled={busy()} onChange={(enabled) => draft.set({ ...config(), enabled })} />
            </View>
            <View class={`gap-3 ${config().enabled ? "" : "opacity-50"}`}>
              <View class="flex-row items-center justify-between gap-3">
                <Text class="text-xs text-app-text">本地时间</Text>
                <TimeField
                  value={config().time}
                  disabled={busy() || !config().enabled}
                  accessibilityLabel="本地时间"
                  onChange={({ value }) => draft.set({ ...config(), time: value.slice(0, 5) })}
                  class="h-9 w-32 flex-row items-center rounded-md border border-app-border bg-app-field px-3 disabled:opacity-50"
                  segmentClass="rounded px-1 text-xs text-app-text tabular-nums focus:bg-app-accent-soft"
                  separatorClass="text-xs text-app-text-muted"
                />
              </View>
              <View>
                <Text class="mb-2 text-xs text-app-text">哪些天</Text>
                <View accessibilityLabel="提醒日" class="flex-row flex-wrap gap-1">
                  <Each of={WEEKDAYS}>
                    {(day, index) => (
                      <Button size="icon-sm" variant={config().weekdays.includes(index() + 1) ? "selected" : "outline"} label={`星期${day()}`} disabled={busy() || !config().enabled} onPress={() => toggleDay(index() + 1)}>
                        {day()}
                      </Button>
                    )}
                  </Each>
                </View>
              </View>
            </View>
            <Text class="text-[11px] leading-5 text-app-text-muted">
              开启后，关闭主窗口会留在菜单栏 / 托盘运行。退出应用后不提醒；电脑休眠超过提醒时间 15 分钟，本次就跳过。正在使用主界面时不打断。
            </Text>
          </>
        )}
      </If>
      <If when={problem()}>
        <Text role="alert" class="text-xs text-destructive">
          {problem() ?? ""}
        </Text>
      </If>
      <View class="flex-row justify-between gap-2">
        <Button
          variant="ghost"
          size="sm"
          disabled={busy()}
          onPress={() => {
            error.set("");
            showDesktopNote(true);
          }}
        >
          试一下
        </Button>
        <Button variant="primary" size="sm" icon={busy() ? "loaderCircle" : undefined} disabled={busy() || !draft()?.time || !draft()?.weekdays.length} onPress={() => void save()}>
          保存提醒
        </Button>
      </View>
    </Popover>
  );
}
