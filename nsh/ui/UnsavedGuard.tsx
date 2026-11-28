import { signal, Text } from "nsh";
import { Application } from "nsh/desktop";
import { t } from "nsh/i18n";
import { discardUnsaved, saveUnsaved, useUnsavedStore } from "../stores/unsaved-store";
import { Button } from "./Button";
import { Dialog } from "./Overlay";
import { toast } from "./Toast";

/** 离开或执行需要已保存内容的操作前的确认：保存、放弃（仅离开时）或取消。整个应用放一个。 */
export function UnsavedGuard() {
  const request = () => useUnsavedStore().request;
  const busy = signal(false);
  const error = signal("");
  const required = () => request()?.kind === "required";
  const cancel = () => {
    if (busy()) return;
    error.set("");
    useUnsavedStore.getState().clear();
    Application.cancelQuitRequest();
  };
  const finish = async (save: boolean) => {
    const current = request();
    if (!current) return;
    busy.set(true);
    error.set("");
    try {
      if (save) await saveUnsaved(current.scope);
      else await discardUnsaved(current.scope);
      useUnsavedStore.getState().clear();
      await current.action();
    } catch (cause) {
      const message = String((cause as Error)?.message || cause);
      error.set(message);
      if (!useUnsavedStore.getState().request) toast.error(message);
    } finally {
      busy.set(false);
    }
  };
  return (
    <Dialog
      alert
      open={!!request()}
      title={t(required() ? "unsaved.requiredTitle" : "unsaved.title")}
      description={t(required() ? "unsaved.requiredBody" : "unsaved.body")}
      closeLabel={t("unsaved.cancel")}
      onClose={cancel}
      footer={
        <>
          <Button variant="ghost" disabled={busy()} onPress={cancel}>
            {t("unsaved.cancel")}
          </Button>
          <If when={!required()}>
            <Button variant="outline" disabled={busy()} onPress={() => void finish(false)}>
              {t("unsaved.discard")}
            </Button>
          </If>
          <Button testID="unsaved-save" variant="primary" icon={busy() ? "loaderCircle" : "save"} disabled={busy()} onPress={() => void finish(true)}>
            {t(required() ? "unsaved.saveContinue" : "unsaved.saveLeave")}
          </Button>
        </>
      }
    >
      <If when={error()}>
        <Text role="alert" class="text-sm text-destructive">{error()}</Text>
      </If>
    </Dialog>
  );
}
