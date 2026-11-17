import { locale, resource, Text, View } from "nsh";
import { t } from "nsh/i18n";
import { listResumes } from "../lib/api";
import { Icon } from "../ui/Icon";

type Resume = Awaited<ReturnType<typeof listResumes>>[number];

function ResumeRow(props: { resume: Resume; last: boolean }) {
  const summary = () =>
    [props.resume.summary?.jobTitle, props.resume.summary?.latestCompany].filter(Boolean).join(" · ") ||
    (props.resume.template === "original-docx" ? "DOCX" : t("dashboard.cardEmptyHint"));
  return (
    <View
      class="flex-row items-center gap-3 border-app-border bg-app-bg px-4 py-3 transition-colors duration-150 hover:bg-app-surface-muted"
      classList={{ "border-b": !props.last }}
    >
      <View class="size-9 shrink-0 items-center justify-center rounded-lg bg-app-surface">
        <Icon name="fileText" size={18} color="app-accent" />
      </View>
      <View class="min-w-0 flex-1">
        <Text class="truncate text-[13px] font-medium text-app-text">{props.resume.title}</Text>
        <Text class="mt-1 truncate text-[11px] text-app-text-muted">{summary()}</Text>
      </View>
      <Text class="shrink-0 text-[12px] text-app-text-muted">
        {t("dashboard.lastEdited", { date: props.resume.updatedAt.toLocaleDateString(locale()) })}
      </Text>
    </View>
  );
}

// 原界面这几句文案内联在页面里、不在 messages 中，这里保持同样的取法。
const zh = () => locale().startsWith("zh");

export function Dashboard() {
  const resumes = resource(listResumes);
  return (
    <View class="mx-auto w-full max-w-[1120px] gap-6 px-8 pt-[30px] pb-9">
      <View>
        <Text class="mb-[5px] text-[10px] font-semibold tracking-[1.2px] text-app-text-muted">RESUMES</Text>
        <Text class="text-[26px] leading-[1.3] font-[650] tracking-[-0.7px] text-app-text">{t("dashboard.title")}</Text>
      </View>
      <If when={resumes.error()}>
        <Text class="text-xs text-destructive">{String(resumes.error())}</Text>
      </If>
      <If when={resumes()}>
        {(list) => (
          <If
            when={list().length > 0}
            else={
              <View class="min-h-[200px] items-center justify-center gap-2.5 rounded-(--radius-panel) border border-app-border/60 bg-app-surface p-7">
                <Icon name="fileText" size={28} color="app-accent" />
                <Text class="text-sm font-semibold text-app-text">{zh() ? "从已有素材开始" : "Start with what you have"}</Text>
                <Text class="max-w-sm text-center text-xs leading-6 text-app-text-muted">
                  {zh()
                    ? "导入现有简历，或用一段话把经历整理成草稿。无需先填完所有资料。"
                    : "Import a resume or describe your experience to create a first draft."}
                </Text>
              </View>
            }
          >
            <View class="overflow-hidden rounded-[10px] border border-app-border bg-app-bg">
              <Each of={list()} key={(resume) => resume.id}>
                {(resume, index) => <ResumeRow resume={resume()} last={index() === list().length - 1} />}
              </Each>
            </View>
            <Text class="px-1 text-[11px] text-app-text-muted">{t("dashboard.resumeCount", { count: list().length })}</Text>
          </If>
        )}
      </If>
    </View>
  );
}
