import { signal } from "nsh";
import { localStorage } from "./local-storage";

type SetState<T> = (partial: Partial<T> | ((state: T) => Partial<T>), replace?: boolean) => void;
type Creator<T> = (set: SetState<T>, get: () => T) => T;

export interface Store<T> {
  /** 在 JSX 或 effect 里调用即订阅：状态变化时读到它的绑定会更新。 */
  (): T;
  <U>(selector: (state: T) => U): U;
  getState(): T;
  setState: SetState<T>;
  subscribe(listener: (state: T, previous: T) => void): () => void;
}

/** 全局状态容器：状态放在一个 signal 里，动作与状态同住一个对象，写法与原 store 一致。 */
export function create<T>(): (creator: Creator<T>) => Store<T>;
export function create<T>(creator: Creator<T>): Store<T>;
export function create<T>(creator?: Creator<T>): Store<T> | ((creator: Creator<T>) => Store<T>) {
  if (!creator) return (deferred: Creator<T>) => create<T>(deferred);
  const listeners = new Set<(state: T, previous: T) => void>();
  let current!: T;
  const state = signal<T>(undefined as T, { equals: false });
  const setState: SetState<T> = (partial, replace) => {
    const next = typeof partial === "function" ? partial(current) : partial;
    if (Object.is(next, current)) return;
    const previous = current;
    current = replace ? (next as T) : { ...current, ...next };
    state.set(current);
    for (const listener of [...listeners]) listener(current, previous);
  };
  const getState = () => current;
  current = creator(setState, getState);
  state.set(current);
  const store = ((selector?: (state: T) => unknown) => (selector ? selector(state()) : state())) as Store<T>;
  store.getState = getState;
  store.setState = setState;
  store.subscribe = (listener) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  return store;
}

/** 把状态（或 partialize 选出的部分）以 `{ state }` 的 JSON 存在设置存储的 `name` 键下，创建时读回。 */
export function persist<T>(creator: Creator<T>, options: { name: string; partialize?: (state: T) => Partial<T> }): Creator<T> {
  return (set, get) => {
    const save = () => localStorage.setItem(options.name, JSON.stringify({ state: (options.partialize ?? ((s) => s))(get()) }));
    const initial = creator((partial, replace) => {
      set(partial, replace);
      save();
    }, get);
    const raw = localStorage.getItem(options.name);
    return raw ? { ...initial, ...(JSON.parse(raw).state as Partial<T>) } : initial;
  };
}
