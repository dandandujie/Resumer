import { computed, effect, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import * as api from "../../lib/api";
import { appLocale, zh } from "../../lib/locale";
import { localStorage } from "../../lib/local-storage";
import { listResumeWorkspaces, type ResumeWorkspaceMetadata } from "../../lib/resume-workspace-api";
import { navigate } from "../../lib/router";
import { aggregateJournal, buildAgenda, useJournalStore } from "../../stores/journal-store";
import { useUIStore } from "../../stores/ui-store";
import type { Resume } from "../../types/resume";
import { Button, Segments, TextAction } from "../../ui/Button";
import { Input, Select } from "../../ui/Field";
import { Icon } from "../../ui/Icon";
import { confirm, Panel, Skeleton } from "../../ui/Overlay";
import { toast } from "../../ui/Toast";
import { ResumeCard, ResumeListItem, WorkspaceLink } from "./ResumeItems";

type Sort = "lastEdited" | "created" | "nameAsc" | "nameDesc";
type ViewMode = "list" | "grid";
const SORTS: { value: Sort; label: string }[] = [
  { value: "lastEdited", label: "dashboard.sortLastEdited" },
  { value: "created", label: "dashboard.sortCreated" },
  { value: "nameAsc", label: "dashboard.sortNameAsc" },
  { value: "nameDesc", label: "dashboard.sortNameDesc" },
];
const VIEW_KEY = "jade_dashboard_view";

function sortResumes(resumes: Resume[], sort: Sort) {
  const time = (resume: Resume) => new Date(sort === "created" ? resume.createdAt : resume.updatedAt).getTime();
  return [...resumes].sort((a, b) =>
    sort === "nameAsc" ? a.title.localeCompare(b.title) : sort === "nameDesc" ? b.title.localeCompare(a.title) : time(b) - time(a),
  );
}

const agendaTime = (value: string | undefined) => {
  const ms = value ? Date.parse(value) : Number.NaN;
  if (!Number.isFinite(ms)) return value ?? "";
  return new Date(ms).toLocaleString(appLocale() === "en" ? "en-US" : "zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
};

// 简历列表由首页与新建、导入流程共享：那些流程完成后调用 refreshResumes。
const resumes = signal<Resume[] | null>(null);
export async function refreshResumes() {
  try {
    resumes.set(await api.listResumes());
  } catch (error) {
    resumes.set(resumes() ?? []);
    toast.error(String(error));
  }
}

function Metric(props: { label: string; value: number }) {
  return (
    <View class="min-w-0 flex-1 rounded-(--radius-panel) border border-app-border bg-app-surface px-5 py-[18px]">
      <Text class="text-xs font-medium text-app-text-muted">{props.label}</Text>
      <Text class="mt-2.5 text-[26px] leading-[1.2] font-semibold tracking-[-0.6px] text-app-text tabular-nums">{props.value}</Text>
    </View>
  );
}

export function Dashboard() {
  const openModal = (modal: "create-resume" | "import" | "generate-resume") => useUIStore.getState().openModal(modal);
  const query = signal("");
  const sort = signal<Sort>("lastEdited");
  const view = signal<ViewMode>(localStorage.getItem(VIEW_KEY) === "grid" ? "grid" : "list");
  const scope = signal<"base" | "all">("base");
  const workspaces = signal<ResumeWorkspaceMetadata[] | null>(null);
  const workspaceError = signal("");

  const loadWorkspaces = () => {
    listResumeWorkspaces().then(
      (items) => {
        workspaces.set(items);
        workspaceError.set("");
      },
      (error) => {
        workspaces.set([]);
        workspaceError.set(String(error));
      },
    );
  };
  void refreshResumes();
  void useJournalStore.getState().hydrate();
  // 简历增删后归属关系随之变化，重新读取。
  effect(() => {
    if (resumes()) loadWorkspaces();
  });

  const list = () => resumes() ?? [];
  const metadata = computed(() => new Map((workspaces() ?? []).map((item) => [item.resumeId, item])));
  const targetCount = (id: string) => (workspaces() ?? []).filter((item) => item.sourceResumeId && item.baseResumeId === id).length;
  const filtered = computed(() =>
    sortResumes(
      list().filter(
        (r) =>
          (scope() === "all" || (!workspaceError() && !metadata().get(r.id)?.sourceResumeId)) &&
          r.title.toLowerCase().includes(query().trim().toLowerCase()),
      ),
      sort(),
    ),
  );
  const applications = () => useJournalStore().applications;
  const aggregate = computed(() => aggregateJournal(applications()));
  const agenda = computed(() => buildAgenda(applications()).slice(0, 4));

  const changeView = (next: ViewMode) => {
    view.set(next);
    localStorage.setItem(VIEW_KEY, next);
  };
  const act = (work: () => Promise<unknown>) => async () => {
    try {
      await work();
      await refreshResumes();
    } catch (error) {
      toast.error(String(error));
    }
  };
  const remove = async (resume: Resume) => {
    const hasTargets = (workspaces() ?? []).some(
      (item) => item.sourceResumeId === resume.id || (item.baseResumeId === resume.id && item.resumeId !== resume.id),
    );
    const retained = zh() ? "已有定向稿会保留，仍可查看创建时的来源。" : "Existing targeted versions and their source snapshots are retained.";
    const confirmed = await confirm({
      title: t("dashboard.deleteConfirmTitle"),
      description: t("dashboard.deleteConfirmMessage", { title: resume.title }) + (hasTargets ? `\n${retained}` : ""),
      confirmLabel: t("dashboard.delete"),
      cancelLabel: t("dashboard.cancel"),
      destructive: true,
    });
    if (confirmed) await act(() => api.deleteResume(resume.id))();
  };
  const duplicate = (resume: Resume) => act(() => api.duplicateResume(resume.id));
  const rename = (resume: Resume) => (title: string) => void act(() => api.updateResume(resume.id, { title }))();
  const link = (resume: Resume) => (
    <If when={metadata().get(resume.id)}>{(m) => <WorkspaceLink resumeId={resume.id} metadata={m()} targetCount={targetCount(resume.id)} />}</If>
  );

  const emptyMessage = () =>
    workspaceError()
      ? zh()
        ? "简历归属暂不可用，请重试或查看全部简历。"
        : "Relationships unavailable. Retry or view all resumes."
      : scope() === "base" && !query().trim()
        ? zh()
          ? "没有基础简历。新建或导入一份，开始积累经历。"
          : "No base resumes. Create or import one to begin."
        : t("dashboard.noSearchResults");

  return (
    <View testID="dashboard" class="mx-auto w-full max-w-[1120px] gap-6 px-8 pt-[30px] pb-9">
      <View class="flex-row flex-wrap items-end justify-between gap-3.5">
        <View>
          <Text class="mb-[5px] text-[10px] font-semibold tracking-[1.2px] text-app-text-muted">RESUMES</Text>
          <Text class="text-[26px] leading-[1.3] font-[650] tracking-[-0.7px] text-app-text">{t("dashboard.title")}</Text>
          <Text class="mt-2 text-[13px] leading-[1.6] text-app-text-muted">
            {zh() ? "基础简历积累经历，定向稿适配岗位与场景。" : "Keep your experience in base resumes; tailor versions for each opportunity."}
          </Text>
        </View>
        <View class="flex-row flex-wrap items-center gap-1.5">
          <Button variant="outline" size="sm" icon="upload" onPress={() => openModal("import")}>
            {t("dashboard.importJson")}
          </Button>
          <Button variant="primary" size="sm" icon="plus" onPress={() => openModal("create-resume")}>
            {zh() ? "新建基础简历" : "Create base"}
          </Button>
        </View>
      </View>

      <View class="flex-row items-center justify-between gap-5 rounded-xl border border-app-border bg-app-surface px-5 py-4">
        <View class="min-w-0 flex-1">
          <Text class="text-sm font-semibold tracking-[-0.15px] text-app-text">{zh() ? "让经历慢慢长出细节" : "Keep the details of your experience"}</Text>
          <Text class="mt-[3px] text-xs leading-[1.6] text-app-text-muted">
            {zh() ? "开始实习或工作后，随口留下片段。下次写简历时，再把它们找回来。" : "Capture moments from each role, ready for your next resume."}
          </Text>
        </View>
        <Button variant="outline" size="sm" trailingIcon="arrowUpRight" onPress={() => navigate({ name: "workNotes" })}>
          {zh() ? "我的经历" : "My experience"}
        </Button>
      </View>

      <View accessibilityLabel={zh() ? "求职概况" : "Overview"} class="flex-row gap-4">
        <Metric label={zh() ? "简历" : "RESUMES"} value={list().length} />
        <Metric label={zh() ? "投递记录" : "APPLICATIONS"} value={aggregate().totalApplications} />
        <Metric label={zh() ? "进行中" : "IN PROGRESS"} value={aggregate().pendingCount} />
        <Metric label="OFFER" value={aggregate().offerCount} />
      </View>

      <View class="gap-3">
        <Segments
          label={zh() ? "简历范围" : "Resume scope"}
          value={scope()}
          options={[
            { value: "base", label: zh() ? "基础简历" : "Base resumes" },
            { value: "all", label: zh() ? "全部简历" : "All resumes" },
          ]}
          onChange={scope.set}
        />
        <If when={workspaceError()}>
          <View role="alert" class="flex-row flex-wrap items-center gap-2">
            <Text class="text-xs text-destructive">{zh() ? "未能加载简历归属，请重试后区分基础与定向稿。" : "Could not load resume relationships."}</Text>
            <Button variant="outline" size="sm" onPress={loadWorkspaces}>
              {zh() ? "重试" : "Retry"}
            </Button>
          </View>
        </If>
        <View class="flex-row flex-wrap items-center justify-between gap-2.5">
          <Input class="h-8 w-full max-w-[260px]" icon="search" placeholder={t("dashboard.searchPlaceholder")} value={query()} onChange={query.set} />
          <View class="flex-row items-center gap-1.5">
            <Select
              size="sm"
              label={zh() ? "排序" : "Sort"}
              value={sort()}
              options={SORTS.map((s) => ({ value: s.value, label: t(s.label) }))}
              onChange={sort.set}
            />
            <Segments
              label={zh() ? "简历视图" : "Resume view"}
              value={view()}
              options={[
                { value: "list", icon: "list", title: t("dashboard.viewList") },
                { value: "grid", icon: "layoutGrid", title: t("dashboard.viewGrid") },
              ]}
              onChange={changeView}
            />
          </View>
        </View>

        <If
          when={resumes() && workspaces()}
          else={
            <View class="gap-2">
              <Skeleton class="h-20 rounded-lg" />
              <Skeleton class="h-20 rounded-lg" />
              <Skeleton class="h-20 rounded-lg" />
            </View>
          }
        >
          <If
            when={list().length > 0}
            else={
              <Panel class="min-h-[200px] items-center justify-center gap-2.5 p-7">
                <Icon name="fileText" size={28} color="app-accent" />
                <Text class="text-sm font-semibold text-app-text">{zh() ? "从已有素材开始" : "Start with what you have"}</Text>
                <Text class="max-w-sm text-center text-xs leading-6 text-app-text-muted">
                  {zh()
                    ? "导入现有简历，或用一段话把经历整理成草稿。无需先填完所有资料。"
                    : "Import a resume or describe your experience to create a first draft."}
                </Text>
                <View class="flex-row gap-1.5">
                  <Button variant="outline" size="sm" icon="upload" onPress={() => openModal("import")}>
                    {t("dashboard.importJson")}
                  </Button>
                  <Button variant="outline" size="sm" icon="sparkles" onPress={() => openModal("generate-resume")}>
                    {t("dashboard.aiGenerate")}
                  </Button>
                </View>
              </Panel>
            }
          >
            <If
              when={filtered().length > 0}
              else={
                <Panel class="min-h-[200px] items-center justify-center p-7">
                  <Text class="text-center text-[13px] text-app-text-muted">{emptyMessage()}</Text>
                </Panel>
              }
            >
              <If
                when={view() === "grid"}
                else={
                  <View class="overflow-hidden rounded-[10px] border border-app-border bg-app-bg">
                    <View class="flex-row justify-between border-b border-app-border bg-app-surface-muted/60 px-4 py-2">
                      <Text class="text-[10px] text-app-text-muted">{zh() ? "名称 / 经历摘要" : "NAME / EXPERIENCE"}</Text>
                      <Text class="text-[10px] text-app-text-muted">{zh() ? "最近编辑" : "LAST EDITED"}</Text>
                    </View>
                    <Each of={filtered()} key={(resume) => resume.id}>
                      {(resume, index) => (
                        <View>
                          <ResumeListItem
                            resume={resume()}
                            onDelete={() => void remove(resume())}
                            onDuplicate={duplicate(resume())}
                            onRename={rename(resume())}
                            last={index() === filtered().length - 1 && !metadata().has(resume().id)} />
                          {link(resume())}
                        </View>
                      )}
                    </Each>
                  </View>
                }
              >
                <View class="grid grid-cols-3 gap-[18px]">
                  <Each of={filtered()} key={(resume) => resume.id}>
                    {(resume) => (
                      <View class="overflow-hidden rounded-[10px] bg-app-bg">
                        <ResumeCard resume={resume()} onDelete={() => void remove(resume())} onDuplicate={duplicate(resume())} onRename={rename(resume())} />
                        {link(resume())}
                      </View>
                    )}
                  </Each>
                </View>
              </If>
            </If>
          </If>
        </If>

        <If when={list().length > 0}>
          <View class="flex-row items-center justify-between px-1">
            <Text class="text-[11px] text-app-text-muted">{t("dashboard.resumeCount", { count: list().length })}</Text>
            <TextAction icon="sparkles" onPress={() => openModal("generate-resume")}>
              {zh() ? "用一段描述生成草稿" : "Create from a description"}
            </TextAction>
          </View>
        </If>
      </View>

      <If when={agenda().length > 0}>
        <Panel>
          <View class="mb-3 flex-row items-center justify-between gap-3">
            <View>
              <Text class="text-sm font-semibold tracking-[-0.15px] text-app-text">{t("dashboard.agendaTitle")}</Text>
              <Text class="mt-[3px] text-xs leading-[1.6] text-app-text-muted">{zh() ? "面试与待跟进事项" : "Interviews and follow-ups"}</Text>
            </View>
            <TextAction trailingIcon="arrowUpRight" onPress={() => navigate({ name: "insights" })}>
              {t("dashboard.journalViewDetails")}
            </TextAction>
          </View>
          <Each of={agenda()} key={(item) => `${item.app.id}-${item.kind}-${item.round?.id}`}>
            {(item, index) => (
              <BaseButton
                onPress={() => navigate({ name: "insights" })}
                class="flex-row items-center justify-between gap-3 border-app-border py-2.5 focus:outline-2 focus:outline-app-accent"
                classList={{ "border-t": index() > 0 }}
              >
                <View class="min-w-0 flex-1 flex-row items-center gap-2">
                  <Text class="shrink truncate text-xs font-medium text-app-text">{item().app.company || (zh() ? "未命名投递" : "Untitled")}</Text>
                  <Text class="shrink-0 text-xs text-app-text-muted">
                    {item().kind === "interview" ? item().round?.round || (zh() ? "面试" : "Interview") : zh() ? "跟进" : "Follow up"}
                  </Text>
                </View>
                <Text class="shrink-0 text-[11px] text-app-text-muted tabular-nums">
                  {item().kind === "interview" ? agendaTime(item().round?.scheduledAt) : item().app.nextFollowUp}
                </Text>
              </BaseButton>
            )}
          </Each>
        </Panel>
      </If>
    </View>
  );
}
