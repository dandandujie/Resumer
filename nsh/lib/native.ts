import { Core } from "resumer/native";

/** 调用核心命令；命令名与参数字段即核心 dispatch 的约定。 */
export const invoke = <T = unknown>(command: string, args: Record<string, unknown> = {}) =>
  Core.invoke(command, args) as Promise<T>;

type Listener = (event: { payload: any }) => void;
const listeners = new Map<string, Set<Listener>>();

/** 订阅核心推送的事件；返回取消订阅的函数（保持 Promise 形式，调用方沿用原写法）。 */
export function listen<T = unknown>(event: string, listener: (event: { payload: T }) => void): Promise<() => void> {
  const set = listeners.get(event) ?? new Set();
  listeners.set(event, set);
  set.add(listener as Listener);
  return Promise.resolve(() => void set.delete(listener as Listener));
}

/** 在界面内部广播事件（原先靠 window 事件或跨窗口 emit 传递的通知）。 */
export function emit(event: string, payload?: unknown) {
  for (const listener of [...(listeners.get(event) ?? [])]) listener({ payload });
}

// 核心事件泵：整个进程只有一个接收端，持续取下一批事件并分发。
void (async () => {
  for (;;) {
    for (const item of (await Core.events()) as { event: string; payload: unknown }[]) emit(item.event, item.payload);
  }
})();
