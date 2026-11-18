import { signal } from "nsh";

export type Route =
  | { name: "dashboard" }
  | { name: "insights" }
  | { name: "knowledge" }
  | { name: "workNotes" }
  | { name: "resumeWorkspace"; id: string }
  | { name: "editor"; id: string };

/** 当前页面。整页切换都经由 navigate，页面自身的状态不放在这里。 */
export const route = signal<Route>({ name: "dashboard" });
export const navigate = (next: Route) => route.set(next);
