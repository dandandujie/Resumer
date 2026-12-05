import { effect, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import * as api from "../../lib/api";
import { resolveExportOfficeFonts } from "../../lib/export-fonts";
import { fontInstalled } from "../../lib/paper-fonts";
import { generateHtml, qrImages } from "../../lib/paper/render";
import { resolveTheme } from "../../lib/theme-config";
import { logError } from "../../stores/error-log-store";
import { useJournalStore } from "../../stores/journal-store";
import { useResumeStore } from "../../stores/resume-store";
import type { Resume } from "../../types/resume";
import { Button } from "../../ui/Button";
import { Switch } from "../../ui/Controls";
import { Input } from "../../ui/Field";
import { Icon, type IconName } from "../../ui/Icon";
import { Dialog, SECTIONED_DIALOG } from "../../ui/Overlay";
import { toast } from "../../ui/Toast";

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
const QUICK_CHANNELS = ["Boss直聘", "实习僧", "官网", "智联招聘", "猎聘", "脉脉"];
/** 导出成功后停留多久再自动关闭。 */
const CLOSE_DELAY_MS = 1200;
const te = (key: string) => t(`export.${key}`);

/** 文件名里的时间戳：yyyyMMddHHmmss。 */
function timestamp(now: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

/** 尝试从简历标题（如「基础简历 · 字节跳动后端」或「字节跳动-后端」）推断目标公司与岗位。 */
function inferTargetFromTitle(title: string): { company: string; role: string } {
  const trimmed = title.trim();
  const derived = trimmed.split("·").map((s) => s.trim()).filter(Boolean);
  const candidate = derived.length >= 2 ? derived[derived.length - 1] : "";
  const cleaned = candidate.replace(/^投递/, "").trim();
  if (!cleaned) return { company: "", role: "" };
  const sep = cleaned.split(/[-—–/]/).map((s) => s.trim()).filter(Boolean);
  if (sep.length >= 2) return { company: sep[0], role: sep.slice(1).join("-") };
  return { company: "", role: cleaned };
}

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
  return api.exportDocx(resumeId, { ...theme, ...(await resolveExportOfficeFonts(theme, fontInstalled)), qrImages: qrImages(resume.sections) }, filename);
}

export function ExportDialog(props: { open: boolean; resumeId: string; onClose: () => void }) {
  const format = signal<ExportFormat>("pdf");
  const state = signal<ExportState>("idle");
  const errorMessage = signal("");
  /** 默认关闭：普通更新导出直接自动关闭，不打扰；仅当用户主动开启时才在导出后展开投递登记。 */
  const trackAfterExport = signal(false);
  const exportedVersionId = signal<string | null>(null);
  const quickCompany = signal("");
  const quickRole = signal("");
  const quickChannel = signal("Boss直聘");
  const recordingApp = signal(false);

  effect(() => {
    if (!props.open) return;
    state.set("idle");
    errorMessage.set("");
    format.set("pdf");
    trackAfterExport.set(false);
    exportedVersionId.set(null);
    recordingApp.set(false);
    const inferred = inferTargetFromTitle(useResumeStore.getState().currentResume?.title || "");
    quickCompany.set(inferred.company);
    quickRole.set(inferred.role);
    quickChannel.set("Boss直聘");
  });

  const shouldShowQuickRecord = () =>
    trackAfterExport() && (format() === "pdf" || format() === "docx");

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
      api
        .createResumeVersion(props.resumeId, "export", format().toUpperCase())
        .then((vid) => exportedVersionId.set(vid))
        .catch((error) => logError(te("title"), String((error as Error)?.message || error)));
      if (!shouldShowQuickRecord()) {
        setTimeout(props.onClose, CLOSE_DELAY_MS);
      }
    } catch (error) {
      const raw = String((error as Error)?.message || error || "");
      errorMessage.set(raw.includes("CHROME_NOT_FOUND") ? te("chromeMissing") : raw || te("error"));
      state.set("error");
    }
  };

  const recordApplication = async () => {
    if (!quickCompany().trim() && !quickRole().trim()) {
      return toast.error("请至少填写公司或岗位名称");
    }
    recordingApp.set(true);
    try {
      const saved = await api.intakeCommitSmart({
        entry: {
          company: quickCompany().trim() || "未命名公司",
          role: quickRole().trim(),
          channel: quickChannel(),
          status: "submitted",
        },
        resumeId: props.resumeId,
        resumeVersionId: exportedVersionId(),
      });
      await useJournalStore.getState().hydrate();
      toast.success(`已记为今日投递「${saved.company}」并绑定导出版本`);
      props.onClose();
    } catch (cause) {
      toast.error(String((cause as Error)?.message || cause));
    } finally {
      recordingApp.set(false);
    }
  };

  const status = (icon: IconName, color: "app-accent" | "app-text-secondary" | "app-status-danger", message: () => string) => (
    <View class="items-center justify-center gap-3 py-8">
      <Icon name={icon} size={32} color={color} />
      <Text class={`text-center text-sm font-medium ${color === "app-status-danger" ? "text-app-status-danger" : "text-app-text-secondary"}`}>{message()}</Text>
    </View>
  );

  const showQuickRecord = () => state() === "success" && shouldShowQuickRecord();

  return (
    <Dialog
      {...SECTIONED_DIALOG}
      open={props.open}
      icon="fileDown"
      title={te("title")}
      description={te("description")}
      closeLabel={te("cancel")}
      onClose={() => state() !== "exporting" && !recordingApp() && props.onClose()}
      footer={
        <>
          <If when={state() === "idle" || state() === "error"}>
            <Button variant="outline" onPress={props.onClose}>
              {te("cancel")}
            </Button>
            <Button testID="export-confirm" variant="primary" onPress={() => void run()}>
              {te("export")}
            </Button>
          </If>
          <If when={showQuickRecord()}>
            <Button variant="ghost" disabled={recordingApp()} onPress={props.onClose}>
              直接关闭
            </Button>
            <Button
              testID="export-record-application"
              variant="primary"
              icon={recordingApp() ? "loaderCircle" : "briefcase"}
              disabled={recordingApp()}
              onPress={() => void recordApplication()}
            >
              {recordingApp() ? "正在记录…" : "记为今日投递"}
            </Button>
          </If>
        </>
      }
    >
      <View class="py-5">
        <If when={state() === "idle"}>
          <View class="gap-3">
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
            <If when={format() === "pdf"}>
              <Text class="text-xs leading-5 text-app-text-muted">
                适合直接投递与打印（已内置可嵌入字体，避免 WPS 出现 Type3 乱码）。若需在 WPS / Word 中继续改字调版，建议导出 DOCX。
              </Text>
            </If>
            <If when={format() === "pdf" || format() === "docx"}>
              <View class="flex-row items-center justify-between gap-3 rounded-lg bg-app-surface-muted px-3 py-2">
                <Text class="text-xs text-app-text-secondary">导出后顺手记一条投递（可选，默认关闭）</Text>
                <Switch label="导出后顺手记一条投递" checked={trackAfterExport()} onChange={trackAfterExport.set} />
              </View>
            </If>
          </View>
        </If>
        <If when={state() === "exporting"}>{status("loaderCircle", "app-accent", () => te("exporting"))}</If>
        <If when={state() === "success" && !showQuickRecord()}>{status("circleCheck", "app-text-secondary", () => te("success"))}</If>
        <If when={showQuickRecord()}>
          <View class="gap-4">
            <View class="flex-row items-center gap-2.5 rounded-lg bg-app-surface-muted px-3.5 py-2.5">
              <Icon name="circleCheck" size={18} color="app-accent" />
              <Text class="text-sm font-medium text-app-text">{`${te("success")}（已自动留档版本快照）`}</Text>
            </View>
            <View class="gap-3 rounded-[10px] border border-app-border bg-app-surface p-4">
              <Text class="text-xs font-semibold text-app-text">记录本次投递（自动关联当前简历与导出版本）</Text>
              <View class="grid grid-cols-2 gap-2.5">
                <Input label="投递公司" placeholder="公司名称（如 字节跳动）" value={quickCompany()} onChange={quickCompany.set} />
                <Input label="投递岗位" placeholder="岗位名称（如 产品经理）" value={quickRole()} onChange={quickRole.set} />
              </View>
              <View class="flex-row flex-wrap items-center gap-1.5">
                <Text class="text-[11px] text-app-text-muted">渠道：</Text>
                <Each of={QUICK_CHANNELS} key={(ch) => ch}>
                  {(ch) => (
                    <BaseButton
                      onPress={() => quickChannel.set(ch())}
                      class={`rounded-md border px-2 py-0.5 ${
                        quickChannel() === ch()
                          ? "border-app-accent bg-app-accent-soft"
                          : "border-app-border bg-app-surface hover:bg-app-hover"
                      }`}
                    >
                      <Text class={`text-[11px] ${quickChannel() === ch() ? "font-medium text-app-accent" : "text-app-text"}`}>{ch()}</Text>
                    </BaseButton>
                  )}
                </Each>
              </View>
            </View>
          </View>
        </If>
        <If when={state() === "error"}>{status("circleAlert", "app-status-danger", () => errorMessage() || te("error"))}</If>
      </View>
    </Dialog>
  );
}
