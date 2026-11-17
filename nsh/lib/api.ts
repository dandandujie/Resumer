import { Core } from "resumer/native";
import { normalizeResumeData } from "../../src/lib/resume-api-data";

/** 调用核心命令；命令名与参数沿用原 Tauri 命令的约定。 */
export const invoke = <T>(command: string, args: Record<string, unknown> = {}) =>
  Core.invoke(command, args) as Promise<T>;

let cachedUserId: Promise<string> | undefined;
// 失败的结果不缓存，下一次调用重新尝试。
const userId = () =>
  (cachedUserId ??= invoke<{ id: string }>("ensure_user").then(
    (user) => user.id,
    (error) => {
      cachedUserId = undefined;
      throw error;
    },
  ));

export async function listResumes() {
  const data = await invoke<Record<string, unknown>[]>("list_resumes", { userId: await userId() });
  return data.map(normalizeResumeData);
}
