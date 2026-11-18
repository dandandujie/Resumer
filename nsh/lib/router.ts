import { signal } from "nsh";
import { hasUnsaved, useUnsavedStore } from "../stores/unsaved-store";

export type Route =
  | { name: "dashboard" }
  | { name: "insights" }
  | { name: "knowledge" }
  | { name: "workNotes" }
  | { name: "resumeWorkspace"; id: string }
  | { name: "editor"; id: string };

/** 当前页面。整页切换都经由 navigate，页面自身的状态不放在这里。 */
export const route = signal<Route>({ name: "dashboard" });

/** 切换页面；有未保存的修改时先询问保存、放弃或取消。 */
export function navigate(next: Route) {
  if (hasUnsaved()) useUnsavedStore.getState().ask(() => route.set(next));
  else route.set(next);
}
