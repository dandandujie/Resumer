import { signal } from "nsh";
import { invoke } from "../../lib/native";

/** 桌面小窗是否打开，以及打开时是否取得键盘焦点（定时提醒到点时不抢焦点）。 */
export const desktopNote = signal<{ open: boolean; focus: boolean }>({ open: false, focus: false });

/** 打开随手记小窗；手动入口（托盘、试一下）会聚焦，定时提醒不会。 */
export function showDesktopNote(focus: boolean) {
  desktopNote.set({ open: true, focus });
}

export function hideDesktopNote() {
  desktopNote.set({ open: false, focus: false });
}

/** 检查提醒的间隔。 */
const TICK_MS = 15_000;

/** 定时询问核心此刻是否该提醒；领到提醒就打开小窗。mainFocused 为主窗口可见且聚焦。 */
export function startReminderClock(mainFocused: () => boolean) {
  return setInterval(async () => {
    try {
      if (await invoke<boolean>("note_reminder_claim", { mainFocused: mainFocused() })) showDesktopNote(false);
    } catch (error) {
      await invoke("note_reminder_failed", { error: String((error as Error)?.message || error) }).catch(() => undefined);
    }
  }, TICK_MS);
}
