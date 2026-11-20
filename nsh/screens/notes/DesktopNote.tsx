import { effect, Scroll, signal, Text, View } from "nsh";
import { displays, Window, type WindowRef } from "nsh/desktop";
import { localStorage } from "../../lib/local-storage";
import { listen } from "../../lib/native";
import * as api from "../../lib/note-reminder-api";
import { navigate } from "../../lib/router";
import { listExperiences } from "../../lib/work-notes-api";
import { useWorkNotesStore } from "../../stores/work-notes-store";
import type { WorkExperience } from "../../types/work-notes";
import { Button } from "../../ui/Button";
import { Select } from "../../ui/Field";
import { desktopNote, hideDesktopNote } from "./desktop-note";
import { NoteComposer } from "./NoteComposer";

const WINDOW_ID = "desktop-note";
const WIDTH = 300;
const MIN_HEIGHT = 188;
const MAX_HEIGHT = 520;
/** 小窗与屏幕可用区域边缘的距离。 */
const EDGE = 12;
const EXPERIENCE_KEY = "resumer_desktop_experience";
type Dismiss = "close" | "skip" | "snooze" | "saved";

/** 气泡里的小伙伴：两只眼睛和一道微笑。 */
function Friend() {
  return (
    <View class="h-5 w-[25px] rounded-[10px] bg-app-summary">
      <View class="absolute top-[-3px] left-[5px] h-[13px] w-4 rounded-full bg-app-summary" />
      <View class="absolute top-[7px] left-[7px] size-[2.5px] rounded-full bg-app-text-muted" />
      <View class="absolute top-[7px] left-[14px] size-[2.5px] rounded-full bg-app-text-muted" />
      <View class="absolute top-[10px] left-[9px] h-1 w-1.5 rounded-b-[7px] border-b border-app-text-muted" />
    </View>
  );
}

/** 随手记桌面小窗：无边框的圆角气泡，停在屏幕右下角；内容决定高度。草稿在收起后保留。 */
export function DesktopNote(props: { onShowMain: () => void }) {
  const experiences = signal<WorkExperience[]>([]);
  const experienceId = signal(localStorage.getItem(EXPERIENCE_KEY) || "");
  const reminderEnabled = signal(false);
  const error = signal("");
  const closing = signal(false);
  let window: WindowRef | undefined;

  const experience = () => experiences().find((item) => item.id === experienceId()) || experiences().find((item) => item.current) || experiences()[0];
  const refresh = () => {
    api.getNoteReminder().then((value) => reminderEnabled.set(value.config.enabled), (cause) => error.set(String((cause as Error)?.message || cause)));
    listExperiences().then(experiences.set, (cause) => error.set(String((cause as Error)?.message || cause)));
  };
  void listen("note-reminder-changed", refresh);
  effect(() => {
    useWorkNotesStore().revision;
    if (desktopNote().open) refresh();
  });

  const dismiss = async (action: Dismiss) => {
    closing.set(true);
    error.set("");
    try {
      await api.dismissNoteReminder(action);
      hideDesktopNote();
    } catch (cause) {
      error.set(`${action === "saved" ? "原话已保存，" : ""}小窗未能收起：${String((cause as Error)?.message || cause)}`);
    } finally {
      closing.set(false);
    }
  };
  /** 贴着所在屏幕可用区域的右下角摆放，高度随内容变化时底边不动。 */
  const place = (height: number) => {
    const area = (window?.state()?.display ?? displays().find((display) => display.primary))?.visibleBounds;
    if (!window || !area) return;
    const fitted = Math.min(Math.max(height, MIN_HEIGHT), MAX_HEIGHT, area.size.height - EDGE * 2);
    window.setBounds({ origin: { x: area.origin.x + area.size.width - WIDTH - EDGE, y: area.origin.y + area.size.height - fitted - EDGE }, size: { width: WIDTH, height: fitted } });
  };

  return (
    <Window
      id={WINDOW_ID}
      kind="panel"
      ref={(node: WindowRef) => (window = node)}
      open={desktopNote().open}
      title="随手记 · Resumer"
      frame="none"
      transparent
      shadow={false}
      resizable={false}
      minimizable={false}
      maximizable={false}
      level="floating"
      workspaces="all"
      taskbar={false}
      activate={desktopNote().focus}
      closeOnEscape
      defaultSize={{ width: WIDTH, height: MIN_HEIGHT }}
      onOpenChange={({ open }) => !open && hideDesktopNote()}
    >
      <View testID="desktop-note" class={`flex-1 p-2.5 transition-opacity duration-[110ms] motion-reduce:transition-none ${closing() ? "opacity-0" : ""}`}>
        <View class="shrink overflow-hidden rounded-tl-[35px] rounded-tr-[32px] rounded-br-[36px] rounded-bl-[26px] border border-app-border bg-app-surface shadow-sm" onLayout={({ bounds }) => place(bounds.size.height + 20)}>
          <View class="flex-row items-center justify-between gap-2 pt-[13px] pr-[17px] pl-[19px]">
            <View desktop={{ windowDrag: true }} class="min-w-0 flex-1 flex-row items-center gap-2">
              <Friend />
              <Text class="text-xs font-medium text-app-text">留一点今天</Text>
            </View>
            <Button variant="ghost" size="icon-xs" icon="x" label="收起，保留草稿（Esc）" class="rounded-full" disabled={closing()} onPress={() => void dismiss("close")} />
          </View>
          <Scroll class="shrink">
            <View class="px-[17px] pt-[7px] pb-[13px]">
              <If
                when={experience()}
                else={
                  <View class="items-start px-0.5 pt-[5px] pb-0.5">
                    <Text class="text-[13px] font-medium text-app-text">从一段经历开始</Text>
                    <Text class="mt-[5px] mb-3 text-[11px] leading-[1.7] text-app-text-muted">给工作里的小事，一个落脚处。</Text>
                    <Button
                      size="sm"
                      onPress={() => {
                        props.onShowMain();
                        navigate({ name: "workNotes" });
                        void dismiss("close");
                      }}
                    >
                      去添加工作 / 实习
                    </Button>
                  </View>
                }
              >
                {(current) => (
                  <Each of={[current().id]}>
                    {() => (
                      <NoteComposer
                        desktop
                        experience={current()}
                        onSaved={() => dismiss("saved")}
                        desktopOptions={
                          <>
                            <If when={experiences().length > 1}>
                              <Select
                                quiet
                                label="记录到哪段经历"
                                value={current().id}
                                options={experiences().map((item) => ({ value: item.id, label: `${item.company} · ${item.position}` }))}
                                onChange={(id) => {
                                  experienceId.set(id);
                                  localStorage.setItem(EXPERIENCE_KEY, id);
                                }}
                              />
                            </If>
                            <View class="flex-row justify-end gap-[3px]">
                              <If when={reminderEnabled()}>
                                <Button variant="ghost" size="xs" disabled={closing()} onPress={() => void dismiss("snooze")}>
                                  15 分钟后
                                </Button>
                              </If>
                              <Button variant="ghost" size="xs" disabled={closing()} onPress={() => void dismiss("skip")}>
                                今天先不了
                              </Button>
                            </View>
                          </>
                        }
                      />
                    )}
                  </Each>
                )}
              </If>
              <If when={error() || useWorkNotesStore().error}>
                <Text role="alert" class="mt-2 text-[11px] leading-[1.6] text-destructive">
                  {error() || useWorkNotesStore().error}
                </Text>
              </If>
            </View>
          </Scroll>
        </View>
      </View>
    </Window>
  );
}
