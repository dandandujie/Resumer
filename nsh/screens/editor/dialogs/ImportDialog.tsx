import { effect, Picker, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import * as api from "../../../lib/api";
import { normalizeResumeDates } from "../../../lib/resume-date";
import { navigate } from "../../../lib/router";
import { useResumeStore } from "../../../stores/resume-store";
import { Button } from "../../../ui/Button";
import { Icon } from "../../../ui/Icon";
import { Dialog } from "../../../ui/Overlay";

type ImportMode = "new" | "replace";
type ImportState = "idle" | "importing" | "success" | "error";

const MIME_BY_EXTENSION: Record<string, string> = {
  json: "application/json",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};
const MEGABYTE = 1024 * 1024;
// 完整中文字体嵌入后的 DOCX 可能超过 20 MB，必须能重新导入自己导出的文件。
const MAX_DOCX_MB = 64;
const MAX_FILE_MB = 20;
const UNTITLED = "未命名简历";
/** 导入成功后停留多久再关闭对话框。 */
const CLOSE_DELAY_MS = 600;
const ti = (key: string, values?: Record<string, unknown>) => t(`import.${key}`, values);

const fileType = (file: File) => MIME_BY_EXTENSION[file.name.split(".").pop()?.toLowerCase() || ""] || file.type || "";

/** 导入简历：JSON 恢复数据，DOCX/PDF/图片交给 AI 解析；编辑器内可选择替换当前简历。 */
export function ImportDialog(props: { open: boolean; targetResumeId?: string; onClose: () => void; onImported?: () => void }) {
  const file = signal<File | null>(null);
  const mode = signal<ImportMode>("new");
  const state = signal<ImportState>("idle");
  const error = signal("");
  effect(() => {
    if (!props.open) return;
    file.set(null);
    mode.set("new");
    state.set("idle");
    error.set("");
  });

  const fail = (message: string) => {
    error.set(message);
    state.set("error");
  };
  const choose = async () => {
    const [picked] = await Picker.pickFiles({ filters: [{ name: ti("supportedFiles"), extensions: Object.keys(MIME_BY_EXTENSION) }] });
    if (!picked?.file) return;
    const type = fileType(picked.file);
    if (!Object.values(MIME_BY_EXTENSION).includes(type)) return fail(ti("invalidFormat"));
    const max = type === MIME_BY_EXTENSION.docx ? MAX_DOCX_MB : MAX_FILE_MB;
    if (picked.file.size > max * MEGABYTE) return fail(ti("fileTooLarge", { max }));
    file.set(picked.file);
    error.set("");
    state.set("idle");
  };

  const importJson = async (source: File, replaceId: string | undefined) => {
    const data = JSON.parse(await source.text());
    if (!Array.isArray(data.sections)) throw new Error(ti("invalidFormat"));
    const sections = normalizeResumeDates(data.sections);
    if (!replaceId) return api.createResume({ title: data.title || UNTITLED, template: data.template, language: data.language, themeConfig: data.themeConfig, sections });
    await useResumeStore.getState().flushPendingSave();
    await api.createResumeVersion(replaceId, "import", ti("beforeJsonReplace"));
    await api.updateResume(replaceId, { title: data.title || UNTITLED, sections });
    return replaceId;
  };
  const run = async () => {
    const source = file();
    if (!source) return;
    state.set("importing");
    error.set("");
    try {
      const replaceId = mode() === "replace" ? props.targetResumeId : undefined;
      const resumeId =
        fileType(source) === MIME_BY_EXTENSION.json ? await importJson(source, replaceId) : await api.parseResumeFile({ file: source, targetResumeId: replaceId });
      if (replaceId) {
        const current = await api.getResume(resumeId);
        if (!current) throw new Error(ti("invalidFormat"));
        useResumeStore.getState().setResume(current);
      }
      state.set("success");
      props.onImported?.();
      setTimeout(() => {
        props.onClose();
        if (!replaceId) navigate({ name: "editor", id: resumeId });
      }, CLOSE_DELAY_MS);
    } catch (caught) {
      fail(caught instanceof SyntaxError ? ti("invalidFormat") : caught instanceof Error ? caught.message : ti("error"));
    }
  };

  return (
    <Dialog
      open={props.open}
      icon="upload"
      title={ti("title")}
      description={ti("unifiedDescription")}
      closeLabel={ti("cancel")}
      onClose={() => state() !== "importing" && props.onClose()}
      footer={
        <>
          <Button variant="outline" disabled={state() === "importing"} onPress={props.onClose}>
            {ti("cancel")}
          </Button>
          <Button testID="import-confirm" variant="primary" disabled={!file() || state() === "importing"} onPress={() => void run()}>
            {ti("importBtn")}
          </Button>
        </>
      }
    >
      <View class="gap-4 py-3">
        <If when={props.targetResumeId}>
          <View accessibilityLabel={ti("title")} class="grid grid-cols-2 gap-2 rounded-lg bg-app-surface-muted p-1">
            <Each of={["new", "replace"] as const}>
              {(value) => (
                <BaseButton
                  selected={mode() === value()}
                  onPress={() => mode.set(value())}
                  class="items-center rounded-md px-3 py-2 selected:bg-app-surface selected:shadow-sm focus:outline-2 focus:outline-app-accent"
                >
                  <Text class={`text-sm ${mode() === value() ? "font-medium text-app-text" : "text-app-text-muted"}`}>{ti(value() === "new" ? "newResume" : "replaceCurrent")}</Text>
                </BaseButton>
              )}
            </Each>
          </View>
        </If>
        <BaseButton
          testID="import-choose"
          accessibilityLabel={ti("selectAnyFile")}
          onPress={() => void choose()}
          class="items-center rounded-lg border-2 border-dashed border-app-border p-8 transition-colors hover:border-app-accent focus:outline-2 focus:outline-offset-[3px] focus:outline-app-accent"
        >
          <If
            when={file()}
            else={
              <View class="items-center">
                <Icon name="upload" size={32} color="app-text-muted" />
                <Text class="mt-2 text-sm font-medium text-app-text">{ti("selectAnyFile")}</Text>
                <Text class="mt-1 text-center text-xs text-app-text-muted">{`${ti("supportedFiles")}\n${ti("aiImport")}`}</Text>
              </View>
            }
          >
            <Icon name="fileText" size={32} color="app-text-secondary" />
            <Text class="mt-2 max-w-full truncate text-sm font-medium text-app-text">{file()!.name}</Text>
          </If>
        </BaseButton>
        <If when={state() === "importing"}>
          <View class="flex-row items-center justify-center gap-2">
            <Icon name="loaderCircle" size={16} color="app-text" />
            <Text class="text-sm text-app-text">{ti("importing")}</Text>
          </View>
        </If>
        <If when={state() === "success"}>
          <View class="flex-row items-center justify-center gap-2">
            <Icon name="circleCheck" size={16} color="app-text-secondary" />
            <Text class="text-sm text-app-text-secondary">{ti("success")}</Text>
          </View>
        </If>
        <If when={state() === "error"}>
          <View role="alert" class="flex-row items-center justify-center gap-2">
            <Icon name="circleAlert" size={16} color="app-status-danger" />
            <Text class="shrink text-sm text-app-status-danger">{error()}</Text>
          </View>
        </If>
      </View>
    </Dialog>
  );
}
