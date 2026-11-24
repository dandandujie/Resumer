import { type JSX, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import * as api from "../../lib/api";
import { appLocale, zh } from "../../lib/locale";
import { plainText } from "../../lib/resume-text";
import { navigate } from "../../lib/router";
import { type PendingModal, useEditorStore } from "../../stores/editor-store";
import { logError } from "../../stores/error-log-store";
import {
  type Application,
  APPLICATION_STATUSES,
  type ApplicationStatus,
  CHANNEL_PRESETS,
  INTERVIEW_FORMATS,
  type InterviewFormat,
  type InterviewRound,
  type MockInterview,
  nextInterview,
  NO_PROPOSALS,
  OUTCOME_RESULTS,
  type OutcomeResult,
  useJournalStore,
} from "../../stores/journal-store";
import { useKnowledgeStore } from "../../stores/knowledge-store";
import { useResumeStore } from "../../stores/resume-store";
import { useSettingsStore } from "../../stores/settings-store";
import { useUIStore } from "../../stores/ui-store";
import type { PracticeSession } from "../../types/practice";
import { Button, Segments, TextAction } from "../../ui/Button";
import { Disclosure } from "../../ui/Controls";
import { DateField, Input, Select, Textarea } from "../../ui/Field";
import { Icon, type IconName } from "../../ui/Icon";
import { confirm, Menu } from "../../ui/Overlay";
import { toast } from "../../ui/Toast";
import { KnowledgeProposalCard } from "../ai/ProposalCards";
import { ApplicationAssistant } from "./ApplicationAssistant";
import { FORMAT_KEY, formatUnixSeconds, OUTCOME_KEY, STATUS_KEY } from "./labels";
import { RecordingsPanel } from "./RecordingsPanel";

const NONE = "__none__";
const tj = (key: string) => t(`journal.${key}`);
type DetailTab = "overview" | "interviews" | "outcome";

export interface ResumeOption {
  id: string;
  title: string;
}

/**
 * 把投递记录的 JD / 公司 / 岗位交给编辑器里的 AI 对话框。
 * 当前就在这份简历的编辑器里则直接打开；否则跳转过去，编辑器加载后自动打开。
 */
export function launchResumeTool(app: Application, modal: PendingModal, options: { round?: string; before?: () => void } = {}) {
  if (!app.resumeId) return;
  options.before?.();
  useEditorStore.getState().setToolPrefill({ applicationId: app.id, company: app.company, role: app.role, jd: app.jd, round: options.round });
  if (useResumeStore.getState().currentResume?.id === app.resumeId) return useUIStore.getState().openModal(modal);
  useEditorStore.getState().setPendingModal(modal);
  navigate({ name: "editor", id: app.resumeId });
}

function Field(props: { label: string; class?: string; children: JSX.Element }) {
  return (
    <View class={`min-w-0 ${props.class ?? ""}`}>
      <Text class="text-[11px] leading-[19px] font-medium text-app-text-muted">{props.label}</Text>
      {props.children}
    </View>
  );
}

function Heading(props: { children: string }) {
  return <Text class="text-[13px] font-semibold text-app-text">{props.children}</Text>;
}

function ToolButton(props: { icon: IconName; label: string; disabled?: boolean; hint?: string; onPress: () => void }) {
  return (
    <BaseButton
      disabled={props.disabled}
      accessibilityLabel={props.hint ? `${props.label}（${props.hint}）` : props.label}
      onPress={props.onPress}
      class="flex-row items-center gap-1 rounded-full border border-app-border bg-app-surface px-2.5 py-1 transition-colors hover:bg-app-hover disabled:opacity-40 focus:outline-2 focus:outline-app-accent"
    >
      <Icon name={props.icon} size={12} color="app-text-secondary" />
      <Text class="text-[11px] font-medium text-app-text-secondary">{props.label}</Text>
    </BaseButton>
  );
}

/** 一次已存档的模拟面试：评价与对话记录按需展开。 */
export function MockItem(props: { mock: MockInterview; onRemove: () => void }) {
  const open = signal(false);
  const transcriptOpen = signal(false);
  const title = () => [props.mock.company, props.mock.role].filter(Boolean).join(" · ") || tj("archiveTitlePrefix");
  return (
    <View class="rounded-md border border-app-border">
      <View class="flex-row items-center gap-2 px-3 py-2">
        <BaseButton onPress={() => open.update((value) => !value)} class="min-w-0 flex-1 flex-row items-center gap-2 focus:outline-2 focus:outline-app-accent">
          <Icon name={open() ? "chevronUp" : "chevronDown"} size={12} color="app-text-muted" />
          <Text class="min-w-0 shrink truncate text-xs font-medium text-app-text">{title()}</Text>
          <Text class="shrink-0 text-[10px] text-app-text-muted">{formatUnixSeconds(props.mock.createdAt)}</Text>
        </BaseButton>
        <Button variant="ghost" size="icon-xs" icon="trash2" label={t("common.delete")} onPress={props.onRemove} />
      </View>
      <If when={open()}>
        <View class="gap-2 border-t border-app-border px-3 py-2">
          <If when={props.mock.feedback}>
            <Text class="text-xs text-app-text-muted">{tj("mockFeedback")}</Text>
            <View class="rounded-md bg-app-surface-muted/40 p-2.5"><Text class="text-xs leading-relaxed text-app-text">{props.mock.feedback}</Text></View>
          </If>
          <If when={props.mock.transcript}>
            <Disclosure class="rounded-md border border-app-border px-3 py-1.5" tone="app-text" titleClass="font-medium" contentClass="mt-1.5 pb-1.5" title={tj("mockTranscript")} open={transcriptOpen()} onToggle={() => transcriptOpen.update((value) => !value)}>
              <Text class="text-[11px] leading-relaxed text-app-text-muted">{props.mock.transcript}</Text>
            </Disclosure>
          </If>
        </View>
      </If>
    </View>
  );
}

function RoundEditor(props: { index: number; round: InterviewRound; highlighted: boolean; onChange: (patch: Partial<InterviewRound>) => void; onRemove: () => void }) {
  const moreOpen = signal(false);
  const round = () => props.round;
  return (
    <View testID={`round-${props.round.id}`} class={`rounded-md border p-2.5 ${props.highlighted ? "border-app-accent" : "border-app-border"}`}>
      <View class="mb-2 flex-row items-center gap-2">
        <Text class="shrink-0 text-[11px] font-semibold text-app-text-muted">{`#${props.index + 1}`}</Text>
        <Input class="min-w-0 flex-1" value={round().round} placeholder={tj("fieldRoundPlaceholder")} onChange={(value) => props.onChange({ round: value })} />
        <Select size="sm" class="w-24" label={tj("fieldRoundPlaceholder")} value={round().format ?? "video"} options={INTERVIEW_FORMATS.map((f) => ({ value: f, label: tj(FORMAT_KEY[f]) }))} onChange={(format: InterviewFormat) => props.onChange({ format })} />
        <Button variant="ghost" size="icon-xs" icon="trash2" label={t("common.delete")} onPress={props.onRemove} />
      </View>
      <Disclosure class="py-1" contentClass="mt-3" title="时间、地点与面试官（按需补充）" open={moreOpen()} onToggle={() => moreOpen.update((value) => !value)}>
        <View class="grid grid-cols-2 gap-3">
          <Field label={tj("fieldScheduledAt")}>
            <DateField time label={tj("fieldScheduledAt")} value={round().scheduledAt || ""} onChange={(scheduledAt) => props.onChange({ scheduledAt })} />
          </Field>
          <Field label={tj("fieldDuration")}>
            <Input value={round().durationMin === undefined ? "" : String(round().durationMin)} placeholder={tj("durationPlaceholder")} onChange={(value) => props.onChange({ durationMin: value.replace(/\D/g, "") ? Number(value.replace(/\D/g, "")) : undefined })} />
          </Field>
          <Field label={tj("fieldLocation")}>
            <Input value={round().location || ""} placeholder={round().format === "onsite" ? tj("fieldLocationOnsitePlaceholder") : tj("fieldLocationPlaceholder")} onChange={(location) => props.onChange({ location })} />
          </Field>
          <Field label={tj("fieldInterviewer")}>
            <Input value={round().interviewer || ""} onChange={(interviewer) => props.onChange({ interviewer })} />
          </Field>
        </View>
      </Disclosure>
      <View class="mt-2 gap-2">
        <Field label={tj("fieldTopics")}>
          <Input value={round().topics || ""} placeholder={tj("fieldTopicsPlaceholder")} onChange={(topics) => props.onChange({ topics })} />
        </Field>
        <Field label={tj("fieldNotes")}>
          <Textarea value={round().notes || ""} onChange={(notes) => props.onChange({ notes })} />
        </Field>
      </View>
    </View>
  );
}

/** 这条投递上保存过的经历练习：原简历删除后问答仍可回看。 */
function ApplicationPractices(props: { applicationId: string; onOpen: (session: PracticeSession) => void }) {
  const items = signal<PracticeSession[]>([]);
  const error = signal("");
  const opened = signal<string | null>(null);
  const transcript = signal<string | null>(null);
  api.practiceList(undefined, props.applicationId).then(items.set, (cause) => error.set(String((cause as Error)?.message || cause)));
  return (
    <>
      <If when={error()}>
        <Text role="alert" class="text-xs text-destructive">{`练习记录读取失败：${error()}`}</Text>
      </If>
      <If when={items().length > 0}>
        <View accessibilityLabel="已保存的经历练习" class="mb-4 gap-2">
          <Heading>经历练习与复盘</Heading>
          <Each of={items()} key={(session) => session.id}>
            {(session) => (
              <Disclosure
                class="rounded-lg border border-app-border p-3"
                tone="app-text"
                titleClass="leading-6"
                contentClass="mt-2 gap-2"
                title={`${session().target?.label || "综合练习"} · ${session().status === "done" ? "已结束" : "可继续"} · ${new Date(session().createdAt * 1000).toLocaleDateString()}`}
                open={opened() === session().id}
                onToggle={() => opened.set(opened() === session().id ? null : session().id)}
              >
                <Text class="text-xs leading-6 text-app-text-muted">{`依据版本：${session().resumeVersionId}`}</Text>
                {session().target ? <View class="border-l-2 border-app-border pl-2"><Text class="text-xs leading-6 text-app-text">{plainText(session().target!.text)}</Text></View> : null}
                {session().summary ? <Text class="text-xs leading-6 text-app-text">{session().summary!.summary}</Text> : null}
                <Button size="sm" variant="outline" class="self-start" onPress={() => props.onOpen(session())}>
                  打开练习 / 复盘
                </Button>
                <Disclosure titleClass="leading-6" contentClass="gap-2" title="完整问答（原简历删除后仍保留）" open={transcript() === session().id} onToggle={() => transcript.set(transcript() === session().id ? null : session().id)}>
                  <Each of={session().rounds} key={(round) => round.id}>
                    {(round) => (
                      <View class="border-t border-app-border pt-2">
                        <Text class="text-xs leading-6 text-app-text">{`问：${round().question}`}</Text>
                        <Text class="text-xs leading-6 text-app-text">{`${round().action === "answer" ? "答" : round().action === "clarify" ? "疑问" : "跳过"}：${round().answer}`}</Text>
                        <Text class="text-xs leading-6 text-app-text">{round().evaluation.suggestion}</Text>
                      </View>
                    )}
                  </Each>
                </Disclosure>
              </Disclosure>
            )}
          </Each>
        </View>
      </If>
    </>
  );
}

/** 一条投递的详情：概览、面试轮次与结果三个分区。每条投递新建一个实例。 */
export function ApplicationEditor(props: {
  app: Application;
  initialRoundId?: string | null;
  /** 可供关联的简历；不给时不显示简历选择（编辑器内只针对当前简历）。 */
  resumes?: ResumeOption[];
  /** 点击删除时回调；确认与实际删除由宿主处理。 */
  onDelete?: () => void;
  /** 触发 AI 动作前的回调（例如先关掉所在的对话框）。 */
  onBeforeLaunchTool?: () => void;
}) {
  const app = () => props.app;
  const id = props.app.id;
  const journal = useJournalStore.getState();
  const aiConfigured = () => Boolean(useSettingsStore().aiApiKey.trim() && useSettingsStore().aiBaseURL.trim());
  const reflection = () => useJournalStore().reflections[id];
  const proposals = () => useJournalStore().knowledgeProposals[id] ?? NO_PROPOSALS;
  const linkedMocks = () => useJournalStore().mocks.filter((m) => m.applicationId === id);
  const extracting = signal(false);
  const extracted = signal<{ company: string; role: string; jd: string } | null>(null);
  const extractError = signal("");
  const jdExpanded = signal(false);
  const tab = signal<DetailTab>(props.initialRoundId ? "interviews" : "overview");
  const prepRunning = signal(false);
  const prepareOpen = signal(false);
  const optionalOpen = signal(false);

  const set = (patch: Partial<Application>) => journal.updateApplication(id, patch);
  const launch = (modal: PendingModal, round?: string) => launchResumeTool(app(), modal, { round, before: props.onBeforeLaunchTool });
  const resumeMissing = () => !!props.resumes && !!app().resumeId && !props.resumes.some((r) => r.id === app().resumeId);
  const hasResume = () => !!app().resumeId && !resumeMissing();
  const needs = () => (!hasResume() ? tj("actionNeedsResume") : undefined);
  const openSettings = () => {
    useUIStore.getState().setSettingsTab("ai");
    useUIStore.getState().openModal("settings");
  };

  const extract = async () => {
    extracting.set(true);
    extractError.set("");
    try {
      extracted.set(await api.intakeExtract(app().jd));
    } catch (error) {
      extractError.set(String((error as Error)?.message || error));
    } finally {
      extracting.set(false);
    }
  };
  const runInterviewPrep = async () => {
    prepRunning.set(true);
    try {
      await journal.flushApplication(id);
      const page = await api.knowledgeInterviewPrep(id, appLocale());
      toast.success(tj("interviewPrepDone"));
      useKnowledgeStore.getState().requestOpen(page.path, false);
      props.onBeforeLaunchTool?.();
      navigate({ name: "knowledge" });
    } catch (error) {
      logError(tj("interviewPrepFailed"), String((error as Error)?.message || error));
    } finally {
      prepRunning.set(false);
    }
  };
  const saveOutcome = async (result: OutcomeResult | null) => {
    journal.setOutcome(id, result ? { ...(app().outcome || {}), result } : null);
    if (!result) return;
    // 有了结果，顺势问一句是否复盘这次投递。
    const agreed = await confirm({ title: tj("reflectConfirmTitle"), description: tj("reflectConfirmDescription"), confirmLabel: tj("reflectConfirmAction"), cancelLabel: tj("cancel") });
    if (agreed) void journal.reflectApplication(id);
  };
  const openAppliedVersion = () => {
    if (!app().resumeVersionId) return;
    useEditorStore.getState().setPendingVersionId(app().resumeVersionId!);
    launch("version-history");
  };
  const openPractice = (session: PracticeSession) => {
    if (!app().resumeId) return toast.info("原简历已删除，仍可展开查看完整问答和复盘");
    launch("interview");
    useEditorStore.getState().setToolPrefill({ ...session.context, applicationId: id, practiceSessionId: session.id });
  };

  return (
    <View testID="application-editor" class="w-full max-w-[820px] gap-4">
      <If when={reflection()?.status === "running"}>
        <View class="rounded-md bg-app-surface-muted p-2"><Text class="text-xs text-app-text">{tj("reflecting")}</Text></View>
      </If>
      <If when={reflection()?.status === "error"}>
        <View class="rounded-md bg-app-status-danger/10 p-2"><Text role="alert" class="text-xs text-app-status-danger">{reflection()?.error ?? ""}</Text></View>
      </If>
      <If when={reflection()?.status === "done" ? reflection()?.result : undefined}>
        {(result) => (
          <View class="gap-2 rounded-lg border border-app-border bg-app-surface-muted p-3">
            <View class="flex-row items-center justify-between">
              <Heading>{tj("reflectionResult")}</Heading>
              <TextAction
                onPress={() => {
                  useKnowledgeStore.getState().requestOpen(result().experiencePage.path, false);
                  props.onBeforeLaunchTool?.();
                  navigate({ name: "knowledge" });
                }}
              >
                {tj("openExperiencePage")}
              </TextAction>
            </View>
            <Each of={result().insights}>{(item) => <Text class="text-xs leading-[1.6] text-app-text">{`• ${item()}`}</Text>}</Each>
          </View>
        )}
      </If>
      <Each of={proposals()} key={(proposal) => proposal.id}>
        {(proposal) => <KnowledgeProposalCard path={proposal().path} content={proposal().content} reason={proposal().reason} onResolved={() => journal.resolveKnowledgeProposal(proposal().id)} />}
      </Each>

      <View class="flex-row items-center gap-2.5 bg-app-surface py-2.5">
        <View class="min-w-0 flex-1 flex-row">
          <Segments
            fill
            tight
            label={tj("detailsOverview")}
            value={tab()}
            options={[
              { value: "overview", label: tj("detailsOverview") },
              { value: "interviews", label: `${tj("detailsInterviews")} · ${app().interviews.length}` },
              { value: "outcome", label: tj("detailsOutcome") },
            ]}
            onChange={tab.set}
          />
        </View>
        <If when={props.onDelete}>
          <Menu
            trigger={
              <Button variant="ghost" size="sm" icon="ellipsis" label={zh() ? "投递操作" : "Application actions"}>
                {zh() ? "更多" : "More"}
              </Button>
            }
            items={[{ label: zh() ? "删除投递" : "Delete application", icon: "trash2", destructive: true, onSelect: () => props.onDelete?.() }]}
          />
        </If>
      </View>
      <ApplicationAssistant application={props.app} view={tab()} />

      <If when={tab() === "overview"}>
        <View class="gap-5">
          <View class="flex-row gap-4">
            <View class="min-w-0 flex-1 flex-row gap-3">
              <Field label={tj("fieldCompany")} class="flex-1">
                <Input testID="application-company" value={app().company} placeholder={tj("fieldCompany")} onChange={(company) => set({ company })} />
              </Field>
              <Field label={tj("fieldRole")} class="flex-1">
                <Input testID="application-role" value={app().role} placeholder={tj("fieldRole")} onChange={(role) => set({ role })} />
              </Field>
            </View>
            <Field label={tj("fieldStatus")} class="w-[150px]">
              <Select label={tj("fieldStatus")} value={app().status} options={APPLICATION_STATUSES.map((s) => ({ value: s, label: tj(STATUS_KEY[s]) }))} onChange={(status: ApplicationStatus) => set({ status })} />
            </Field>
          </View>

          <View class="gap-2">
            <View class="flex-row items-center justify-between">
              <Heading>招聘信息</Heading>
              <TextAction trailingIcon={jdExpanded() ? "chevronUp" : "chevronDown"} onPress={() => jdExpanded.update((value) => !value)}>
                {jdExpanded() ? tj("jdCollapse") : tj("jdExpand")}
              </TextAction>
            </View>
            <Textarea
              testID="application-jd"
              class={`leading-relaxed ${jdExpanded() ? "min-h-[320px]" : "min-h-[76px]"}`}
              value={app().jd}
              placeholder="直接粘贴招聘信息、JD 或与 HR 的沟通片段，不必先拆分整理。可由 AI 提取公司和岗位，也可以只保留原文。"
              onChange={(jd) => set({ jd })}
            />
            <View class="flex-row flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" icon={extracting() ? "loaderCircle" : "clipboardList"} disabled={extracting() || !app().jd.trim() || !aiConfigured()} onPress={() => void extract()}>
                {extracting() ? "正在提取" : "提取公司与岗位"}
              </Button>
              <If when={!aiConfigured()}>
                <TextAction onPress={openSettings}>配置 AI 后可自动提取</TextAction>
              </If>
            </View>
            <If when={extractError()}>
              <Text role="alert" class="text-xs text-destructive">
                {extractError()}
              </Text>
            </If>
            <If when={extracted()}>
              {(value) => (
                <View testID="intake-preview" class="gap-3 rounded-xl border border-app-border bg-app-surface-muted p-3">
                  <Text class="text-xs font-semibold text-app-text">确认提取结果</Text>
                  <View class="flex-row gap-2">
                    <Text class="flex-1 text-xs text-app-text">{`公司：${value().company || "未提及"}`}</Text>
                    <Text class="flex-1 text-xs text-app-text">{`岗位：${value().role || "未提及"}`}</Text>
                  </View>
                  <Text class="line-clamp-5 text-xs leading-6 text-app-text">{value().jd || "原始招聘信息保持不变"}</Text>
                  <View class="flex-row gap-2">
                    <Button
                      size="sm"
                      onPress={() => {
                        set({ ...(value().company.trim() ? { company: value().company.trim() } : {}), ...(value().role.trim() ? { role: value().role.trim() } : {}) });
                        extracted.set(null);
                      }}
                    >
                      应用公司与岗位
                    </Button>
                    <Button size="sm" variant="ghost" onPress={() => extracted.set(null)}>
                      放弃
                    </Button>
                  </View>
                </View>
              )}
            </If>
            <Disclosure class="py-[9px]" tone="app-text-secondary" titleClass="leading-[18px]" title={zh() ? "针对这个岗位准备" : "Prepare for this role"} open={prepareOpen()} onToggle={() => prepareOpen.update((value) => !value)}>
              <View class="flex-row flex-wrap items-center gap-2">
                <ToolButton icon="fileSearch" label={tj("actionJdAnalysis")} disabled={!hasResume() || !app().jd.trim()} hint={needs() ?? (!app().jd.trim() ? tj("actionNeedsJd") : undefined)} onPress={() => launch("jd-analysis")} />
                <ToolButton icon="penLine" label={tj("actionCoverLetter")} disabled={!hasResume()} hint={needs()} onPress={() => launch("cover-letter")} />
                <ToolButton icon="messagesSquare" label={tj("actionMockInterview")} disabled={!hasResume()} hint={needs()} onPress={() => launch("interview", nextInterview(app())?.round || app().interviews.at(-1)?.round || undefined)} />
                <ToolButton
                  icon={prepRunning() ? "loaderCircle" : "clipboardList"}
                  label={prepRunning() ? tj("interviewPrepRunning") : tj("actionInterviewPrep")}
                  disabled={!hasResume() || prepRunning() || !aiConfigured()}
                  hint={needs() ?? (!aiConfigured() ? tj("actionNeedsAi") : undefined)}
                  onPress={() => void runInterviewPrep()}
                />
              </View>
            </Disclosure>
          </View>

          <Disclosure class="rounded-xl border border-app-border p-3" tone="app-text" titleClass="font-medium" title="更多投递信息 · 简历、渠道、跟进与联系人（选填）" open={optionalOpen()} onToggle={() => optionalOpen.update((value) => !value)}>
            <View class="grid grid-cols-2 gap-3">
              <If when={props.resumes}>
                <Field label={tj("fieldResume")}>
                  <Select
                    label={tj("fieldResume")}
                    value={resumeMissing() ? NONE : (app().resumeId ?? NONE)}
                    options={[{ value: NONE, label: tj("resumeNone") }, ...(props.resumes ?? []).map((r) => ({ value: r.id, label: r.title }))]}
                    onChange={(value) => set({ resumeId: value === NONE ? null : value })}
                  />
                  {resumeMissing() ? <Text class="text-[11px] text-app-status-danger">{tj("resumeDeleted")}</Text> : null}
                  <If when={!resumeMissing() && app().resumeId && app().resumeVersionId}>
                    <TextAction onPress={openAppliedVersion}>{t("versionHistory.viewApplied")}</TextAction>
                  </If>
                </Field>
              </If>
              <Field label={tj("fieldChannel")}>
                <View class="flex-row items-center gap-1">
                  <Input class="min-w-0 flex-1" value={app().channel} placeholder={tj("fieldChannelPlaceholder")} onChange={(channel) => set({ channel })} />
                  <Menu trigger={<Button variant="ghost" size="icon-sm" icon="chevronDown" label={tj("fieldChannel")} />} items={CHANNEL_PRESETS.map((channel) => ({ label: channel, onSelect: () => set({ channel }) }))} />
                </View>
              </Field>
              <Field label={tj("fieldDate")}>
                <DateField label={tj("fieldDate")} value={app().appliedDate} onChange={(appliedDate) => set({ appliedDate })} />
              </Field>
              <Field label={tj("fieldNextFollowUp")}>
                <DateField label={tj("fieldNextFollowUp")} value={app().nextFollowUp} onChange={(nextFollowUp) => set({ nextFollowUp })} />
              </Field>
              <Field label={tj("fieldHrName")}>
                <Input value={app().hrName} placeholder={tj("fieldHrName")} onChange={(hrName) => set({ hrName })} />
              </Field>
              <Field label={tj("fieldHrContact")}>
                <Input value={app().hrContact} placeholder={tj("fieldHrContactPlaceholder")} onChange={(hrContact) => set({ hrContact })} />
              </Field>
            </View>
          </Disclosure>
          <Field label={tj("fieldNotes")}>
            <Textarea value={app().notes} onChange={(notes) => set({ notes })} />
          </Field>
        </View>
      </If>

      <If when={tab() === "interviews"}>
        <View class="gap-5">
          <RecordingsPanel application={props.app} initialRoundId={props.initialRoundId} />
          <View class="gap-2">
            <View class="flex-row items-center justify-between">
              <Heading>{tj("interviewRounds")}</Heading>
              <Button testID="add-round" variant="outline" size="sm" icon="plus" onPress={() => journal.addInterview(id, {})}>
                {tj("addRound")}
              </Button>
            </View>
            <If when={app().interviews.length > 0} else={<View class="rounded-md border border-dashed border-app-border px-3 py-3"><Text class="text-center text-xs text-app-text-muted">{tj("noRounds")}</Text></View>}>
              <View class="gap-2">
                <Each of={app().interviews} key={(round) => round.id}>
                  {(round, index) => (
                    <RoundEditor
                      index={index()}
                      round={round()}
                      highlighted={round().id === props.initialRoundId}
                      onChange={(patch) => journal.updateInterview(id, round().id, patch)}
                      onRemove={() => journal.removeInterview(id, round().id)}
                    />
                  )}
                </Each>
              </View>
            </If>
          </View>
          <ApplicationPractices applicationId={id} onOpen={openPractice} />
          <If when={linkedMocks().length > 0}>
            <View class="gap-2">
              <Heading>{tj("mocksTab")}</Heading>
              <View class="gap-1.5">
                <Each of={linkedMocks()} key={(mock) => mock.id}>
                  {(mock) => <MockItem mock={mock()} onRemove={() => void journal.removeMock(mock().id)} />}
                </Each>
              </View>
            </View>
          </If>
        </View>
      </If>

      <If when={tab() === "outcome"}>
        <View class="gap-2">
          <View class="flex-row items-center justify-between">
            <Heading>{tj("fieldOutcome")}</Heading>
            <Select
              size="sm"
              class="w-36"
              label={tj("fieldOutcome")}
              value={app().outcome?.result ?? NONE}
              options={[{ value: NONE, label: tj("outcomeNone") }, ...OUTCOME_RESULTS.map((o) => ({ value: o as string, label: tj(OUTCOME_KEY[o]) }))]}
              onChange={(value) => void saveOutcome(value === NONE ? null : (value as OutcomeResult))}
            />
          </View>
          <If when={app().outcome}>
            {(outcome) => (
              <View class="gap-2">
                <Field label={tj("fieldReason")}>
                  <Input value={outcome().reason || ""} onChange={(reason) => journal.setOutcome(id, { ...outcome(), reason })} />
                </Field>
                <Field label={tj("fieldReflection")}>
                  <Textarea value={outcome().reflection || ""} onChange={(reflection) => journal.setOutcome(id, { ...outcome(), reflection })} />
                </Field>
              </View>
            )}
          </If>
        </View>
      </If>
    </View>
  );
}
