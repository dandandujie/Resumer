import { computed, Scroll, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import * as api from "../../lib/api";
import { applicationStatusSummary } from "../../lib/application-status-summary";
import { mergeKnowledgeGraph } from "../../lib/knowledge-graph";
import { zh } from "../../lib/locale";
import { navigate } from "../../lib/router";
import { logError } from "../../stores/error-log-store";
import {
  type AgendaItem,
  aggregateJournal,
  type Application,
  APPLICATION_STATUSES,
  type ApplicationStatus,
  buildAgenda,
  isOverdue,
  type JournalAggregate,
  nextInterview,
  reachedInterview,
  useJournalStore,
} from "../../stores/journal-store";
import type { Resume } from "../../types/resume";
import { Button, Segments } from "../../ui/Button";
import { SearchField, Select } from "../../ui/Field";
import { type ColorToken, Icon } from "../../ui/Icon";
import { Reveal } from "../../ui/Motion";
import { confirm, EMPTY_STATE, Menu } from "../../ui/Overlay";
import { PageTitle } from "../../ui/Page";
import { PAGE_SCROLLBAR } from "../../ui/Scrollbars";
import { ApplicationAssistant } from "../journal/ApplicationAssistant";
import { ApplicationEditor } from "../journal/ApplicationEditor";
import { FORMAT_KEY, formatDateTime, STATUS_KEY, statusTone } from "../journal/labels";
import { ApplicationKanban } from "./Kanban";
import { KnowledgeGraph } from "./KnowledgeGraph";
import { type IntakeMode, SmartIntakeDialog } from "./SmartIntakeDialog";

type FilterKey = "all" | "open" | "interview" | "offer" | "closed" | "overdue";
type SortMode = "updated" | "applied";
type InsightsView = "list" | "kanban" | "graph";
const ALL_RESUMES = "__all__";
const OPEN_STATUSES: ApplicationStatus[] = ["submitted", "screening", "interview"];
const CLOSED_STATUSES: ApplicationStatus[] = ["rejected", "declined", "ghosted"];
/** 结束的投递达到这个数量后，提供整体策略复盘入口。 */
const STRATEGY_REVIEW_MIN = 5;
const AGENDA_PREVIEW = 4;
const NEUTRAL_TONE: ColorToken = "app-text-secondary";
const td = (key: string, values?: Record<string, unknown>) => t(`dashboard.${key}`, values);
const tj = (key: string, values?: Record<string, unknown>) => t(`journal.${key}`, values);
const l = (chinese: string, english: string) => (zh() ? chinese : english);

function matchesFilter(app: Application, key: FilterKey): boolean {
  if (key === "open") return OPEN_STATUSES.includes(app.status);
  if (key === "interview") return reachedInterview(app) && app.status !== "offer";
  if (key === "offer") return app.status === "offer" || app.outcome?.result === "offer";
  if (key === "closed") return CLOSED_STATUSES.includes(app.status);
  if (key === "overdue") return isOverdue(app);
  return true;
}
const searchable = (app: Application, resumeTitle: string | undefined) =>
  [resumeTitle, app.company, app.role, app.channel, app.hrName, app.hrContact, app.notes].filter(Boolean).join(" ").toLowerCase();
/** 数量为零的指标不着色。 */
const toneOf = (item: { count: number; tone: ColorToken }): ColorToken => (item.count ? item.tone : NEUTRAL_TONE);
const titleOf = (app: Application) => [app.company, app.role].filter(Boolean).join(" · ") || tj("untitledCompany");

/** 当前状态分布：每条投递只计一次。 */
function StatusChart(props: { applications: Application[] }) {
  const groups = () => {
    const counts = applicationStatusSummary(props.applications);
    return [
      { count: counts.waiting, label: l("已投递 / 筛选中", "Submitted / screening"), tone: "app-text-secondary" as ColorToken },
      { count: counts.interview, label: l("面试中", "Interviewing"), tone: "app-status-warning" as ColorToken },
      { count: counts.offer, label: "Offer", tone: "app-status-success" as ColorToken },
      { count: counts.closed, label: l("已结束", "Closed"), tone: "app-text-secondary" as ColorToken },
    ];
  };
  return (
    <View accessibilityLabel={l("全部投递的当前状态分布", "Current status of all applications")} class="pb-1">
      <View class="mb-3 flex-row flex-wrap items-baseline gap-x-3 gap-y-1.5">
        <Text class="text-xs font-medium text-app-text-secondary">{l("当前状态", "Current status")}</Text>
        <Text class="text-[11px] text-app-text-muted">{l(`全部 ${props.applications.length} 条投递 · 每条只计一次`, `All ${props.applications.length} applications · counted once`)}</Text>
      </View>
      <View class="flex-row gap-6">
        <Each of={groups()}>
          {(group) => (
            <View class="min-w-0 flex-1 gap-[7px]">
              <View class="flex-row items-baseline justify-between">
                <Text class="text-[11px] text-app-text-muted">{group().label}</Text>
                <Text class={`text-[13px] font-semibold tabular-nums text-${toneOf(group())}`}>{String(group().count)}</Text>
              </View>
              <View class="h-1 overflow-hidden rounded-sm bg-app-border">
                <View class={`h-full rounded-sm bg-${toneOf(group())}`} style={{ width: `${(group().count / props.applications.length) * 100}%` }} />
              </View>
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}

/** 接下来要做的事：未来 7 天的面试与逾期/今日跟进。 */
function Agenda(props: { items: AgendaItem[]; onOpen: (id: string, roundId?: string) => void }) {
  const expanded = signal(false);
  const shown = () => (expanded() ? props.items : props.items.slice(0, AGENDA_PREVIEW));
  const detail = (item: AgendaItem) =>
    item.kind === "interview"
      ? [item.round?.round || tj("stageInterview"), item.round?.format ? tj(FORMAT_KEY[item.round.format]) : null, item.round?.location].filter(Boolean).join(" · ")
      : item.kind === "followUpOverdue"
        ? td("agendaFollowUpOverdue", { date: item.app.nextFollowUp })
        : td("agendaFollowUpToday");
  return (
    <View>
      <View class="mb-3 flex-row items-baseline justify-between">
        <Text class="text-[13px] font-semibold text-app-text">{td("agendaTitle")}</Text>
        <Text class="text-[11px] text-app-text-muted">{td("agendaRange")}</Text>
      </View>
      <If when={shown().length > 0} else={<Text class="py-1 text-xs text-app-text-muted">{td("agendaEmpty")}</Text>}>
        <View class="grid grid-cols-2 gap-x-6 gap-y-1">
          <Each of={shown()} key={(item) => `${item.kind}-${item.app.id}-${item.round?.id ?? ""}`}>
            {(item) => (
              <BaseButton onPress={() => props.onOpen(item().app.id, item().round?.id)} class="flex-row items-start gap-2 rounded-lg px-1 py-2.5 transition-colors hover:bg-app-surface-muted focus:outline-2 focus:outline-app-accent">
                <View class={`size-7 shrink-0 items-center justify-center rounded-lg ${item().kind === "followUpDue" ? "bg-app-accent-soft/40" : "bg-app-hover"}`}>
                  <Icon name={item().kind === "interview" ? "calendarClock" : "alarmClock"} size={14} color={item().kind === "interview" ? "app-status-warning" : item().kind === "followUpOverdue" ? "app-status-danger" : "app-text"} />
                </View>
                <View class="min-w-0 flex-1">
                  <Text class="truncate text-[12.5px] font-semibold text-app-text">{titleOf(item().app)}</Text>
                  <Text class="truncate text-[11px] text-app-text-muted">{detail(item())}</Text>
                  <Text class={`mt-1 text-[11px] font-medium tabular-nums ${item().kind === "followUpOverdue" ? "text-app-status-danger" : "text-app-text-secondary"}`}>
                    {item().kind === "interview" ? formatDateTime(item().round?.scheduledAt) : item().app.nextFollowUp}
                  </Text>
                </View>
              </BaseButton>
            )}
          </Each>
        </View>
        <If when={props.items.length > shown().length}>
          <BaseButton onPress={() => expanded.set(true)} class="self-start px-2.5 pt-1 focus:outline-2 focus:outline-app-accent">
            <Text class="text-xs text-app-accent">{td("agendaMore", { count: props.items.length - shown().length })}</Text>
          </BaseButton>
        </If>
      </If>
    </View>
  );
}

function Funnel(props: { aggregate: JournalAggregate }) {
  const f = () => props.aggregate.funnel;
  const rate = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "");
  const stages = () => [
    { label: td("funnelApplied"), count: f().applied, tone: "bg-app-text", rate: "" },
    { label: td("funnelScreening"), count: f().screening, tone: "bg-app-text-secondary", rate: rate(f().screening, f().applied) },
    { label: td("funnelInterview"), count: f().interview, tone: "bg-app-status-warning", rate: rate(f().interview, f().screening) },
    { label: td("funnelOffer"), count: f().offer, tone: "bg-app-status-success", rate: rate(f().offer, f().interview) },
    { label: td("funnelClosed"), count: f().closed, tone: "bg-app-text-muted", rate: "" },
  ];
  const max = () => Math.max(1, ...stages().map((stage) => stage.count));
  return (
    <If when={f().applied > 0} else={<Text class="py-8 text-center text-[13px] text-app-text-muted">{td("funnelEmpty")}</Text>}>
      <View class="max-w-[660px] gap-2">
        <Each of={stages()}>
          {(stage) => (
            <View class="flex-row items-center gap-2">
              <Text class="w-16 shrink-0 text-[11px] font-medium text-app-text-secondary">{stage().label}</Text>
              <View class="h-6 flex-1 overflow-hidden rounded-md bg-app-surface-muted">
                {/* 有数量的阶段至少露出一小段，避免看起来像零。 */}
                <View class={`h-full rounded-md ${stage().tone}`} style={{ width: `${Math.max(stage().count > 0 ? 6 : 0, (stage().count / max()) * 100)}%` }} />
              </View>
              <Text class="w-8 shrink-0 text-right text-[13px] font-bold text-app-text tabular-nums">{String(stage().count)}</Text>
              <Text class="w-8 shrink-0 text-right text-[10px] text-app-text-muted tabular-nums">{stage().rate}</Text>
            </View>
          )}
        </Each>
      </View>
    </If>
  );
}

function ApplicationRow(props: { app: Application; resumeTitle?: string; resumeDeleted: boolean; last: boolean; onOpen: () => void; onDelete: () => void }) {
  const app = () => props.app;
  const upcoming = () => nextInterview(app());
  const overdue = () => isOverdue(app());
  const followUp = () => !upcoming() && !!app().nextFollowUp && OPEN_STATUSES.includes(app().status);
  const journal = useJournalStore.getState();
  return (
    <View testID={`application-${props.app.id}`} class={`min-h-[86px] flex-row items-center gap-[18px] px-5 py-[18px] transition-colors hover:bg-app-surface-muted ${props.last ? "" : "border-b border-app-border"}`}>
      <BaseButton onPress={props.onOpen} class="min-w-[190px] flex-[1.45] flex-row items-center gap-3 focus:outline-2 focus:outline-app-accent">
        <View class="size-8 shrink-0 items-center justify-center rounded-lg border border-app-border bg-app-surface">
          <Icon name="briefcase" size={16} color="app-text-secondary" />
        </View>
        <View class="min-w-0 flex-1">
          <Text class="truncate text-[13px] font-semibold text-app-text">{app().company || tj("untitledCompany")}</Text>
          <Text class="mt-1 truncate text-xs text-app-text-muted">{[app().role || "—", app().channel, app().appliedDate].filter(Boolean).join(" · ")}</Text>
        </View>
      </BaseButton>
      <Select
        size="sm"
        class="w-[105px] shrink-0"
        tone={statusTone(app().status)}
        label={`${app().company} ${tj("fieldStatus")}`}
        value={app().status}
        options={APPLICATION_STATUSES.map((status) => ({ value: status, label: tj(STATUS_KEY[status]) }))}
        onChange={(status) => journal.updateApplication(props.app.id, { status })}
      />
      <View class="min-w-[110px] flex-[0.8] flex-row items-center gap-1.5">
        <Icon name="fileText" size={14} color="app-text-muted" />
        <Text class={`min-w-0 shrink truncate text-xs ${props.resumeDeleted ? "text-app-status-danger" : "text-app-text-muted"}`}>{props.resumeTitle || (props.resumeDeleted ? tj("resumeDeleted") : tj("resumeNone"))}</Text>
      </View>
      <View class="min-w-[150px] flex-1 flex-row items-center gap-1.5">
        <If when={upcoming()}>
          <Icon name={upcoming()?.format === "onsite" ? "mapPin" : "video"} size={14} color="app-status-warning" />
          <Text class="min-w-0 shrink text-xs leading-[1.6] text-app-text-secondary">{[upcoming()?.round || tj("stageInterview"), formatDateTime(upcoming()?.scheduledAt), upcoming()?.location].filter(Boolean).join(" · ")}</Text>
        </If>
        <If when={followUp()}>
          <Icon name="alarmClock" size={14} color={overdue() ? "app-status-danger" : "app-text-muted"} />
          <Text class={`min-w-0 shrink text-xs leading-[1.6] ${overdue() ? "font-medium text-app-status-danger" : "text-app-text-secondary"}`}>
            {overdue() ? td("agendaFollowUpOverdue", { date: app().nextFollowUp }) : `${tj("followUpDue")} ${app().nextFollowUp}`}
          </Text>
        </If>
        <If when={!upcoming() && !followUp()}>
          <Text class="truncate text-xs text-app-text-muted">{app().interviews.length > 0 ? tj("roundsCount", { count: app().interviews.length }) : "—"}</Text>
        </If>
      </View>
      <Menu
        wideIcons
        trigger={<Button variant="ghost" size="icon-sm" icon="ellipsisVertical" label={l("投递操作", "Application actions")} />}
        items={[
          { label: td("insightsRowDetail"), icon: "briefcase", onSelect: props.onOpen },
          { label: td("insightsRowOpenResume"), icon: "fileText", disabled: !app().resumeId || props.resumeDeleted, onSelect: () => app().resumeId && navigate({ name: "editor", id: app().resumeId! }) },
          { label: l("复盘并沉淀", "Reflect and save insights"), icon: "fileText", disabled: useJournalStore().reflections[props.app.id]?.status === "running", onSelect: () => void journal.reflectApplication(props.app.id) },
          { label: t("common.delete"), icon: "trash2", separated: true, destructive: true, onSelect: props.onDelete },
        ]}
      />
    </View>
  );
}

/** 求职动态：全部投递的列表、看板与关系图谱；点开一条进入其详情工作区。 */
export function Insights() {
  const journal = useJournalStore.getState();
  const applications = () => useJournalStore().applications;
  const resumes = signal<Resume[]>([]);
  const filter = signal<FilterKey>("all");
  const resumeFilter = signal(ALL_RESUMES);
  const query = signal("");
  const sortMode = signal<SortMode>("updated");
  const selectedId = signal<string | null>(null);
  const selectedRoundId = signal<string | null>(null);
  const view = signal<InsightsView>("list");
  const graph = signal<api.KnowledgeGraphData>({ nodes: [], edges: [] });
  const funnelOpen = signal(false);
  const intakeModal = signal<IntakeMode | null>(null);

  void journal.hydrate();
  api.listResumes().then((items) => resumes.set(items as Resume[]), (error) => logError(td("journalTitle"), String(error)));
  api.knowledgeGraph().then(graph.set, (error) => logError(tj("viewGraph"), String(error)));

  const resumeMap = computed(() => new Map(resumes().map((resume) => [resume.id, resume.title])));
  const aggregate = computed(() => aggregateJournal(applications()));
  const agenda = computed(() => buildAgenda(applications()));
  const selected = () => applications().find((app) => app.id === selectedId()) || null;
  const filtered = computed(() => {
    const keyword = query().trim().toLowerCase();
    return applications()
      .filter((app) => matchesFilter(app, filter()))
      .filter((app) => resumeFilter() === ALL_RESUMES || app.resumeId === resumeFilter())
      .filter((app) => !keyword || searchable(app, app.resumeId ? resumeMap().get(app.resumeId) : undefined).includes(keyword))
      .sort((a, b) => (sortMode() === "applied" ? (b.appliedDate || "").localeCompare(a.appliedDate || "") || b.createdAt - a.createdAt : b.updatedAt - a.updatedAt));
  });
  const mergedGraph = computed(() =>
    mergeKnowledgeGraph(graph(), applications(), useJournalStore().mocks, resumes(), { application: tj("graphUntitledApplication"), interview: tj("graphInterview"), mockInterview: tj("graphMockInterview") }),
  );
  const filters = (): { key: FilterKey; label: string; count: number }[] => [
    { key: "all", label: td("insightsFilterAll"), count: applications().length },
    { key: "open", label: td("journalPending"), count: aggregate().pendingCount },
    { key: "interview", label: td("journalInterviews"), count: applications().filter((app) => matchesFilter(app, "interview")).length },
    { key: "offer", label: td("funnelOffers"), count: aggregate().offerCount },
    { key: "closed", label: td("funnelClosed"), count: aggregate().funnel.closed },
    { key: "overdue", label: td("funnelOverdue"), count: aggregate().overdueFollowUps },
  ];
  const summary = (): { key: FilterKey; label: string; count: number; tone: ColorToken }[] => [
    { key: "open", label: td("funnelInProgress"), count: aggregate().pendingCount, tone: "app-text-secondary" },
    { key: "offer", label: td("funnelOffers"), count: aggregate().offerCount, tone: "app-status-success" },
    { key: "overdue", label: td("funnelOverdue"), count: aggregate().overdueFollowUps, tone: "app-status-danger" },
  ];
  const finishedCount = () => applications().filter((app) => app.status === "offer" || CLOSED_STATUSES.includes(app.status)).length;

  const open = (id: string | null, roundId: string | null = null) => {
    selectedRoundId.set(roundId);
    selectedId.set(id);
  };
  const create = async () => {
    const created = await journal.createApplication({ resumeId: resumeFilter() !== ALL_RESUMES ? resumeFilter() : resumes().length === 1 ? resumes()[0].id : null });
    open(created.id);
  };
  const remove = async (app: Application) => {
    if (!(await confirm({ title: td("insightsConfirmDelete"), description: titleOf(app), confirmLabel: t("common.delete"), cancelLabel: t("common.cancel"), destructive: true }))) return;
    if (selectedId() === app.id) selectedId.set(null);
    await journal.deleteApplication(app.id);
  };
  const clearFilters = () => {
    query.set("");
    filter.set("all");
    resumeFilter.set(ALL_RESUMES);
  };
  const detailApps = () => (filtered().some((app) => app.id === selectedId()) ? filtered() : applications());

  return (
    <If
      when={selected()}
      else={
        <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 flex-1">
          <Reveal testID="insights" class="mx-auto w-full max-w-[1120px] gap-6 px-8 pt-[30px] pb-9">
            <View class="flex-row flex-wrap items-end justify-between gap-3.5">
              <View>
                <PageTitle>{td("journalTitle")}</PageTitle>
                <View accessibilityLabel={td("funnelTitle")} class="mt-3 flex-row flex-wrap gap-[18px]">
                  <Each of={summary()}>
                    {(metric) => (
                      <BaseButton
                        selected={filter() === metric().key}
                        onPress={() => {
                          filter.set(metric().key);
                          if (view() === "graph") view.set("list");
                        }}
                        class="group flex-row items-baseline gap-[7px] focus:outline-2 focus:outline-offset-[3px] focus:outline-app-accent"
                      >
                        <Text class="text-xs text-app-text-muted group-hover:text-app-text group-selected:text-app-text">{metric().label}</Text>
                        <Text class={`text-[13px] leading-[19px] font-semibold tabular-nums text-${toneOf(metric())}`}>{String(metric().count)}</Text>
                      </BaseButton>
                    )}
                  </Each>
                </View>
              </View>
              <View class="flex-row flex-wrap items-center gap-1.5">
                <If when={finishedCount() >= STRATEGY_REVIEW_MIN}>
                  <Button variant="ghost" size="sm" onPress={() => void api.knowledgeStrategyReview().catch((error) => logError(tj("strategyReview"), String(error)))}>
                    {tj("strategyReview")}
                  </Button>
                </If>
                <Button testID="boss-helper-open" variant="outline" size="sm" icon="plugZap" onPress={() => intakeModal.set("boss-helper")}>
                  {l("Boss直聘助手", "Boss-Helper")}
                </Button>
                <Button testID="smart-intake-open" variant="outline" size="sm" icon="camera" onPress={() => intakeModal.set("capture")}>
                  {l("截图/文本入库", "Quick capture")}
                </Button>
                <Button testID="mail-sync-open" variant="outline" size="sm" icon="mail" onPress={() => intakeModal.set("mail")}>
                  {l("邮箱同步", "Sync mail")}
                </Button>
                <Button testID="application-create" variant="primary" size="sm" icon="plus" onPress={() => void create()}>
                  {tj("addApplication")}
                </Button>
              </View>
            </View>
            <If when={useJournalStore().loaded && applications().length > 0}>
              <StatusChart applications={applications()} />
            </If>
            <View accessibilityLabel={tj("applicationsHeading")} class="min-w-0 overflow-hidden rounded-(--radius-panel) border border-app-border bg-app-surface">
              <View class="flex-row flex-wrap items-center justify-between gap-4 px-5 pt-5 pb-4">
                <View class="flex-row items-baseline gap-3">
                  <Text class="text-sm font-semibold text-app-text">{tj("applicationsHeading")}</Text>
                  <Text class="text-xs text-app-text-muted">{td("insightsTotal", { count: filtered().length })}</Text>
                </View>
                <If when={view() !== "graph"}>
                  <SearchField class="ml-auto h-[34px] w-full max-w-[250px] gap-[9px] rounded-(--radius-control) px-2.5" placeholder={td("insightsSearchPlaceholder")} value={query()} onChange={query.set} />
                </If>
                <Segments
                  label={tj("viewLabel")}
                  value={view()}
                  options={[
                    { value: "list", label: tj("viewList"), icon: "layoutList" },
                    { value: "kanban", label: tj("viewKanban"), icon: "columns3" },
                    { value: "graph", label: tj("viewGraph"), icon: "network" },
                  ]}
                  onChange={view.set}
                />
              </View>
              <If when={view() !== "graph"}>
                <View class="flex-row flex-wrap items-center gap-3 border-b border-app-border px-5 pb-[18px]">
                  <View accessibilityLabel={tj("fieldStatus")} class="mr-auto flex-row flex-wrap gap-1">
                    <Each of={filters()}>
                      {(item) => (
                        <BaseButton selected={filter() === item().key} onPress={() => filter.set(item().key)} class="group flex-row items-center gap-1.5 rounded-md px-[9px] py-1.5 hover:bg-app-hover selected:bg-app-selection focus:outline-2 focus:outline-app-accent">
                          <Text class={`text-xs ${filter() === item().key ? "font-medium text-app-text" : "text-app-text-muted group-hover:text-app-text"}`}>{item().label}</Text>
                          <Text class="text-[11px] text-app-text-muted tabular-nums">{String(item().count)}</Text>
                        </BaseButton>
                      )}
                    </Each>
                  </View>
                  <Select class="max-w-40" icon="fileText" label={td("insightsAllResumes")} value={resumeFilter()} options={[{ value: ALL_RESUMES, label: td("insightsAllResumes") }, ...resumes().map((resume) => ({ value: resume.id, label: resume.title }))]} onChange={resumeFilter.set} />
                  <Select
                    label={l("投递排序", "Sort applications")}
                    value={sortMode()}
                    options={[
                      { value: "updated", label: td("insightsSortUpdated") },
                      { value: "applied", label: td("insightsSortApplied") },
                    ]}
                    onChange={sortMode.set}
                  />
                </View>
              </If>
              <If when={view() === "graph"}>
                <Each of={[`${mergedGraph().nodes.length}:${mergedGraph().edges.length}`]}>
                  {() => <KnowledgeGraph nodes={mergedGraph().nodes} edges={mergedGraph().edges} onNodeClick={(node) => node.id.startsWith("application:") && open(node.id.slice("application:".length))} />}
                </Each>
              </If>
              <If when={view() === "kanban"}>
                <Scroll
                  horizontal
                  scrollbar={PAGE_SCROLLBAR}
                  // 底部多留 8：横向滚动条在原界面里占这一条的高度，这里它浮在内容上。
                  class="px-4 pt-4 pb-6"
                >
                  <View>
                    <Text class="mb-3.5 text-xs leading-[18px] text-app-text-muted">{tj("kanbanHint")}</Text>
                    <ApplicationKanban applications={filtered()} onOpen={(id) => open(id)} onStatusChange={(id, status) => journal.updateApplication(id, { status })} />
                  </View>
                </Scroll>
              </If>
              <If when={view() === "list"}>
                <If when={useJournalStore().loaded} else={<View class="p-7"><Text class="text-center text-[13px] text-app-text-muted">{t("common.loading")}</Text></View>}>
                  <If
                    when={applications().length > 0}
                    else={
                      <View class={EMPTY_STATE}>
                        <Icon name="briefcase" size={28} color="app-accent" />
                        <Text class="text-center text-[13px] text-app-text-muted">{td("journalEmpty")}</Text>
                        <Button variant="outline" size="sm" icon="plus" onPress={() => void create()}>
                          {tj("addApplication")}
                        </Button>
                      </View>
                    }
                  >
                    <If
                      when={filtered().length > 0}
                      else={
                        <View class={EMPTY_STATE}>
                          <Text class="text-center text-[13px] text-app-text-muted">{td("insightsNoFilteredActivity")}</Text>
                          <Button size="sm" variant="ghost" onPress={clearFilters}>
                            {l("清除筛选", "Clear filters")}
                          </Button>
                        </View>
                      }
                    >
                      <View class="min-h-10 flex-row items-center gap-[18px] bg-app-surface-muted px-5">
                        <Text class="min-w-[190px] flex-[1.45] text-[11px] text-app-text-muted">{`${tj("fieldCompany")} / ${tj("fieldRole")}`}</Text>
                        <Text class="w-[105px] shrink-0 text-[11px] text-app-text-muted">{tj("fieldStatus")}</Text>
                        <Text class="min-w-[110px] flex-[0.8] text-[11px] text-app-text-muted">{tj("fieldResume")}</Text>
                        <Text class="min-w-[150px] flex-1 text-[11px] text-app-text-muted">{l("下一步", "Next step")}</Text>
                        <View class="w-8" />
                      </View>
                      <Each of={filtered()} key={(app) => app.id}>
                        {(app, index) => (
                          <ApplicationRow
                            app={app()}
                            resumeTitle={app().resumeId ? resumeMap().get(app().resumeId!) : undefined}
                            resumeDeleted={!!app().resumeId && !resumeMap().has(app().resumeId!)}
                            last={index() === filtered().length - 1}
                            onOpen={() => open(app().id)}
                            onDelete={() => void remove(app())}
                          />
                        )}
                      </Each>
                    </If>
                  </If>
                </If>
              </If>
              <View class="border-t border-app-border px-5 py-3">
                <ApplicationAssistant onCreated={(id) => open(id)} />
              </View>
            </View>
            <View class="gap-4">
              <Agenda items={agenda()} onOpen={(id, roundId) => open(id, roundId ?? null)} />
              <View class="border-t border-app-border">
                <BaseButton accessibilityLabel={td("funnelTitle")} onPress={() => funnelOpen.update((value) => !value)} class="flex-row items-center gap-4 py-3.5 focus:outline-2 focus:outline-app-accent">
                  <Text class="text-xs font-medium text-app-text-secondary">{td("funnelTitle")}</Text>
                  <Text class="mr-auto text-xs text-app-text-muted">{`${td("funnelOfferRate")} ${applications().length ? `${Math.round((aggregate().offerCount / applications().length) * 100)}%` : "—"}`}</Text>
                  <Text class="text-xs text-app-text-muted">{funnelOpen() ? "−" : "+"}</Text>
                </BaseButton>
                <If when={funnelOpen()}>
                  <View class="pt-2.5 pb-5">
                    <Funnel aggregate={aggregate()} />
                  </View>
                </If>
              </View>
            </View>
            <SmartIntakeDialog
              open={intakeModal() !== null}
              initialMode={intakeModal() ?? "capture"}
              resumes={resumes().map((r) => ({ id: r.id, title: r.title }))}
              onClose={() => intakeModal.set(null)}
              onCommitted={() => undefined}
            />
          </Reveal>
        </Scroll>
      }
    >
      {(current) => (
        <View testID="application-workspace" class="min-h-0 flex-1 px-5 pb-5">
          <View class="min-h-[46px] shrink-0 flex-row items-center justify-between gap-2.5 pb-3">
            <Button testID="application-back" variant="ghost" size="sm" icon="arrowLeft" onPress={() => open(null)}>
              {l("返回投递列表", "All applications")}
            </Button>
            <Text class="text-[11px] text-app-text-muted">{current().company || tj("untitledCompany")}</Text>
          </View>
          <View class="min-h-0 flex-1 flex-row overflow-hidden rounded-[10px] border border-app-border">
            <View class="w-[228px] shrink-0 border-r border-app-border bg-app-surface-muted">
              <View class="flex-row items-center justify-between border-b border-app-border p-3">
                <Text class="text-[11px] font-medium text-app-text-muted">{`${tj("applicationsHeading")} · ${detailApps().length}`}</Text>
                <Button variant="ghost" size="icon-xs" icon="plus" label={tj("addApplication")} onPress={() => void create()} />
              </View>
              <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 flex-1">
                <View class="gap-1 p-2">
                  <Each of={detailApps()} key={(app) => app.id}>
                    {(app) => (
                      <BaseButton selected={current().id === app().id} onPress={() => open(app().id)} class="items-stretch rounded-[7px] p-2.5 hover:bg-app-hover selected:bg-app-accent-soft focus:outline-2 focus:outline-app-accent">
                        <Text class="truncate text-xs font-medium text-app-text">{app().company || tj("untitledCompany")}</Text>
                        <Text class="mt-1 truncate text-[11px] text-app-text-muted">{app().role || "—"}</Text>
                        <Text class={`mt-1.5 text-[10px] text-${statusTone(app().status)}`}>{tj(STATUS_KEY[app().status])}</Text>
                      </BaseButton>
                    )}
                  </Each>
                </View>
              </Scroll>
            </View>
            <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 min-w-0 flex-1 bg-app-bg">
              <View class="p-5">
                <Text class="mb-5 text-xl font-semibold tracking-tight text-app-text">{titleOf(current())}</Text>
                <Each of={[`${current().id}:${selectedRoundId() ?? ""}`]}>
                  {() => <ApplicationEditor app={current()} initialRoundId={selectedRoundId()} resumes={resumes().map((resume) => ({ id: resume.id, title: resume.title }))} onDelete={() => void remove(current())} onBeforeLaunchTool={() => open(null)} />}
                </Each>
              </View>
            </Scroll>
          </View>
        </View>
      )}
    </If>
  );
}
