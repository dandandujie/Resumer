import { effect, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import { Fonts } from "resumer/native";
import * as api from "../../lib/api";
import { resolveExportOfficeFonts } from "../../lib/export-fonts";
import { generateHtml, qrImages } from "../../lib/paper/render";
import { resolveTheme } from "../../lib/theme-config";
import { logError } from "../../stores/error-log-store";
import { useResumeStore } from "../../stores/resume-store";
import type { Resume } from "../../types/resume";
import { Button } from "../../ui/Button";
import { Icon, type IconName } from "../../ui/Icon";
import { Dialog, SECTIONED_DIALOG } from "../../ui/Overlay";

type ExportFormat = "pdf" | "md" | "docx" | "html" | "txt" | "json";
type ExportState = "idle" | "exporting" | "success" | "error";

const FORMATS: { value: ExportFormat; icon: IconName; label: string }[] = [
  { value: "pdf", icon: "fileDown", label: "pdf" },
  { value: "md", icon: "fileCode", label: "markdown" },
  { value: "docx", icon: "fileText", label: "docx" },
  { value: "html", icon: "globe", label: "html" },
  { value: "txt", icon: "textAlignStart", label: "txt" },
  { value: "json", icon: "braces", label: "json" },
];
/** 导出成功后停留多久再关闭对话框。 */
const CLOSE_DELAY_MS = 1500;
const te = (key: string) => t(`export.${key}`);

/** 文件名里的时间戳：yyyyMMddHHmmss。 */
function timestamp(now: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

const installed = async (family: string) => (await Fonts.installed([family]))[0];

/** 按格式导出已保存的简历；用户取消保存对话框时返回 null。 */
async function exportResume(resumeId: string, format: ExportFormat, filename: string): Promise<string | null> {
  if (format === "md") return api.exportMarkdown(resumeId, filename);
  if (format === "txt") return api.exportTxt(resumeId, filename);
  if (format === "json") return api.exportJson(resumeId, filename);
  const resume = (await api.getResume(resumeId)) as Resume | null;
  if (!resume) throw new Error("Resume not found");
  if (format === "pdf") return api.exportPdf(resumeId, generateHtml(resume, true), filename);
  if (format === "html") return api.exportHtml(resumeId, generateHtml(resume, false), filename);
  // Office 字体名由界面的字体方案表给出，核心不再维护第二份映射。
  const theme = resolveTheme(resume.themeConfig);
  return api.exportDocx(resumeId, { ...theme, ...(await resolveExportOfficeFonts(theme, installed)), qrImages: qrImages(resume.sections) }, filename);
}

export function ExportDialog(props: { open: boolean; resumeId: string; onClose: () => void }) {
  const format = signal<ExportFormat>("pdf");
  const state = signal<ExportState>("idle");
  const errorMessage = signal("");
  effect(() => {
    if (!props.open) return;
    state.set("idle");
    errorMessage.set("");
    format.set("pdf");
  });

  const run = async () => {
    state.set("exporting");
    errorMessage.set("");
    try {
      const store = useResumeStore.getState();
      if (store.isDirty) await store.save();
      // 标题里的路径分隔符与 Windows 非法字符会让保存对话框失败
      const title = (store.currentResume?.title || "resume").replace(/[\\/:*?"<>|]+/g, "-").trim() || "resume";
      const saved = await exportResume(props.resumeId, format(), `${title}-${timestamp(new Date())}.${format()}`);
      if (saved === null) return state.set("idle");
      state.set("success");
      // 留档"导出的那一版"，版本历史里能找回 HR 手里的那份
      api.createResumeVersion(props.resumeId, "export", format().toUpperCase()).catch((error) => logError(te("title"), String((error as Error)?.message || error)));
      setTimeout(props.onClose, CLOSE_DELAY_MS);
    } catch (error) {
      const raw = String((error as Error)?.message || error || "");
      errorMessage.set(raw.includes("CHROME_NOT_FOUND") ? te("chromeMissing") : raw || te("error"));
      state.set("error");
    }
  };

  const status = (icon: IconName, color: "app-accent" | "app-text-secondary" | "app-status-danger", message: () => string) => (
    <View class="items-center justify-center gap-3 py-8">
      <Icon name={icon} size={32} color={color} />
      <Text class={`text-center text-sm font-medium ${color === "app-status-danger" ? "text-app-status-danger" : "text-app-text-secondary"}`}>{message()}</Text>
    </View>
  );

  return (
    <Dialog
      {...SECTIONED_DIALOG}
      open={props.open}
      icon="fileDown"
      title={te("title")}
      description={te("description")}
      closeLabel={te("cancel")}
      onClose={() => state() !== "exporting" && props.onClose()}
      footer={
        <If when={state() === "idle" || state() === "error"}>
          <Button variant="outline" onPress={props.onClose}>
            {te("cancel")}
          </Button>
          <Button testID="export-confirm" variant="primary" onPress={() => void run()}>
            {te("export")}
          </Button>
        </If>
      }
    >
      <View class="py-5">
        <If when={state() === "idle"}>
          <View class="grid grid-cols-3 gap-3">
            <Each of={FORMATS} key={(item) => item.value}>
              {(item) => (
                <BaseButton
                  selected={format() === item().value}
                  onPress={() => format.set(item().value)}
                  class="items-center gap-2 rounded-lg border-2 border-app-border bg-app-surface p-4 transition-colors duration-150 hover:border-app-accent hover:bg-app-accent-soft/50 selected:border-app-accent selected:bg-app-accent-soft"
                >
                  <Icon name={item().icon} size={24} color={format() === item().value ? "app-accent" : "app-text-muted"} />
                  <Text class={`text-sm font-medium ${format() === item().value ? "text-app-accent" : "text-app-text-secondary"}`}>{te(item().label)}</Text>
                  <Text class="text-center text-xs text-app-text-muted">{te(`${item().label}Description`)}</Text>
                </BaseButton>
              )}
            </Each>
          </View>
        </If>
        <If when={state() === "exporting"}>{status("loaderCircle", "app-accent", () => te("exporting"))}</If>
        <If when={state() === "success"}>{status("circleCheck", "app-text-secondary", () => te("success"))}</If>
        <If when={state() === "error"}>{status("circleAlert", "app-status-danger", () => errorMessage() || te("error"))}</If>
      </View>
    </Dialog>
  );
}
