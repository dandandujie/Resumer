import { Settings } from "resumer/native";

// 界面设置的同步读写：启动时读入内存，写入时同步更新内存并落盘到应用数据目录。
const entries = new Map<string, string>(Object.entries(Settings.snapshot() as Record<string, string>));

export const localStorage = {
  getItem: (key: string) => entries.get(key) ?? null,
  setItem(key: string, value: string) {
    entries.set(key, value);
    Settings.set(key, value);
  },
  removeItem(key: string) {
    entries.delete(key);
    Settings.set(key, null);
  },
  keys: () => [...entries.keys()],
};
