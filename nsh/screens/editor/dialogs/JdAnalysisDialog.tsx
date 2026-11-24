import { effect, Scroll, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import { analyzeJD } from "../../../lib/ai/client-ai-service";
import * as api from "../../../lib/api";
import { deriveResumeWorkspace } from "../../../lib/resume-workspace-api";
import { navigate } from "../../../lib/router";
import { useEditorStore } from "../../../stores/editor-store";
import { logError } from "../../../stores/error-log-store";
import { useJournalStore } from "../../../stores/journal-store";
import { useResumeStore } from "../../../stores/resume-store";
import { useUIStore } from "../../../stores/ui-store";
import { hasUnsaved, useUnsavedStore } from "../../../stores/unsaved-store";
import { Badge, ScoreCircle } from "../../../ui/Badge";
import { Button } from "../../../ui/Button";
import { Disclosure, Tabs } from "../../../ui/Controls";
import { Input, Textarea } from "../../../ui/Field";
import { type ColorToken, Icon, type IconName } from "../../../ui/Icon";
import { Reveal } from "../../../ui/Motion";
import { BARE_DIALOG, confirm, Dialog, FORM_DIALOG, SECTIONED_DIALOG } from "../../../ui/Overlay";
import { toast } from "../../../ui/Toast";
import { ApplicationContextPicker } from "./ApplicationContextPicker";
import { FailureNotice, formatCheckDate, ScoreTrend } from "./GrammarCheckDialog";

interface JdCheck {
  requirement: string;
  status: string;
  jobQuote: string;
  resumeQuote: string;
  note: string;
  nextAction: string;
  verified: boolean;
}
interface JdAnalysisResult {
  checks?: JdCheck[];
  verdict?: string;
  overallScore: number;
  keywordMatches: string[];
  missingKeywords: string[];
  suggestions: { section: string; current: string; suggested: string }[];
  atsScore: number;
  summary: string;
}
interface HistoryItem {
  id: string;
  overallScore: number;
  atsScore: number;
  jobDescription: string;
  createdAt: string | number;
}

const tj = (key: string) => t(`jdAnalysis.${key}`);
const CHECK_STATUS: Record<string, string> = { supported: "有依据", missing: "简历未体现", conflict: "存在冲突" };
const UNVERIFIED = "待核对";
const ERROR_LIMIT = 160;

function Heading(props: { icon?: IconName; color?: ColorToken; children: string }) {
  return (
    <View class="flex-row items-center gap-1.5">
      {props.icon ? <Icon name={props.icon} size={16} color={props.color ?? "app-text-muted"} /> : null}
      <Text class="text-sm font-semibold text-app-text">{props.children}</Text>
    </View>
  );
}

function Quote(props: { label: string; children: string }) {
  return (
    <Text class="text-xs leading-[1.6] text-app-text">
      <Text class="text-app-text-muted">{props.label}</Text>
      {props.children}
    </Text>
  );
}

function ResultView(props: { result: JdAnalysisResult; jobDescription?: string }) {
  const jdExpanded = signal(false);
  const result = () => props.result;
  return (
    <View class="gap-6 py-4">
      <If when={props.jobDescription}>
        <View class="rounded-lg border border-app-border bg-app-surface-muted/50">
          <BaseButton onPress={() => jdExpanded.update((open) => !open)} class="flex-row items-center gap-1.5 px-3.5 py-2.5 focus:outline-2 focus:outline-app-accent">
            <Icon name="briefcase" size={16} color="app-text-muted" />
            <Text class="min-w-0 flex-1 truncate text-sm font-semibold text-app-text">{tj("jobDescriptionLabel")}</Text>
            <Icon name={jdExpanded() ? "chevronUp" : "chevronDown"} size={16} color="app-text-muted" />
          </BaseButton>
          <If when={jdExpanded()}>
            <View class="border-t border-app-border px-3.5 py-3">
              <Text class="text-sm leading-relaxed text-app-text-secondary">{props.jobDescription}</Text>
            </View>
          </If>
        </View>
      </If>
      <View class="flex-row items-center justify-center gap-10 rounded-xl border border-app-border bg-app-surface-muted/50 py-5">
        <ScoreCircle score={result().overallScore} label={tj("overallScore")} />
        <ScoreCircle score={result().atsScore} label={tj("atsScore")} />
      </View>
      <View class="gap-2">
        <Heading icon="target">{tj("summary")}</Heading>
        <Text class="text-sm leading-relaxed text-app-text-secondary">{result().summary}</Text>
      </View>
      <View accessibilityLabel="岗位匹配依据" class="gap-3">
        <Heading>逐项核对原文</Heading>
        <Text class="text-xs text-app-text-muted">分数仅供参考；请结合岗位要求、简历证据与待补信息判断。</Text>
        <If when={result().checks?.length} else={<View class="rounded-lg border border-app-border p-3"><Text class="text-xs text-app-text-muted">这份历史分析没有逐项原文依据，可重新分析后核对。</Text></View>}>
          <Each of={result().checks ?? []}>
            {(check) => (
              <View class="gap-2 rounded-lg border border-app-border p-3">
                <View class="flex-row flex-wrap items-center gap-2">
                  <Badge>{check().verified ? (CHECK_STATUS[check().status] ?? UNVERIFIED) : UNVERIFIED}</Badge>
                  <Text class="shrink text-xs font-bold text-app-text">{check().requirement}</Text>
                </View>
                <Quote label="岗位原文：">{check().jobQuote || "缺少可核对引用"}</Quote>
                <Quote label="简历原文：">{check().resumeQuote || "未找到对应表述"}</Quote>
                {check().note ? <Text class="text-xs leading-[1.6] text-app-text">{check().note}</Text> : null}
                {check().nextAction ? <Text class="text-xs leading-[1.6] text-app-text">{`下一步：${check().nextAction}`}</Text> : null}
              </View>
            )}
          </Each>
        </If>
      </View>
      <If when={result().keywordMatches.length > 0}>
        <View class="gap-2">
          <Heading icon="shieldCheck" color="app-text-secondary">{tj("keywordMatches")}</Heading>
          <View class="flex-row flex-wrap gap-1.5">
            <Each of={result().keywordMatches}>{(keyword) => <Badge class="border border-app-border bg-app-hover">{keyword()}</Badge>}</Each>
          </View>
        </View>
      </If>
      <If when={result().missingKeywords.length > 0}>
        <View class="gap-2">
          <Heading icon="triangleAlert" color="app-status-warning">{tj("missingKeywords")}</Heading>
          <View class="flex-row flex-wrap gap-1.5">
            <Each of={result().missingKeywords}>{(keyword) => <Badge tone="warning">{keyword()}</Badge>}</Each>
          </View>
        </View>
      </If>
      <If when={result().suggestions.length > 0}>
        <View class="gap-3">
          <Heading icon="lightbulb" color="app-status-warning">{tj("suggestions")}</Heading>
          <View class="gap-2.5">
            <Each of={result().suggestions}>
              {(suggestion) => (
                <View class="items-start gap-2 rounded-lg border border-app-border bg-app-surface p-3.5">
                  <Badge>{suggestion().section}</Badge>
                  <View class="gap-1.5 self-stretch">
                    <View>
                      <Text class="text-xs font-medium text-app-text-muted">{tj("currentState")}</Text>
                      <Text class="text-sm text-app-text-secondary">{suggestion().current}</Text>
                    </View>
                    <View>
                      <Text class="text-xs font-medium text-app-accent">{tj("suggestedChange")}</Text>
                      <Text class="text-sm text-app-text">{suggestion().suggested}</Text>
                    </View>
                  </View>
                </View>
              )}
            </Each>
          </View>
        </View>
      </If>
      <If when={!result().summary && !result().keywordMatches.length && !result().missingKeywords.length && !result().suggestions.length}>
        <Text class="py-8 text-center text-sm text-app-text-muted">{tj("noResults")}</Text>
      </If>
    </View>
  );
}

export function JdAnalysisDialog(props: { open: boolean; resumeId: string; onClose: () => void }) {
  const jobDescription = signal("");
  const company = signal("");
  const role = signal("");
  const targetOpen = signal(false);
  // 从投递记录发起时记住来源，分析完可回写 JD、不再重复录入。
  const sourceApplicationId = signal<string | null>(null);
  const analyzing = signal(false);
  const result = signal<JdAnalysisResult | null>(null);
  const error = signal("");
  const deriving = signal(false);
  const tab = signal<"new" | "history">("new");
  const history = signal<HistoryItem[]>([]);
  const historyLoading = signal(false);
  const historyDetail = signal<{ result: JdAnalysisResult; jobDescription: string } | null>(null);
  const detailLoading = signal(false);
  // 同一组派生参数重试时复用请求标识，保持幂等。
  let deriveRequest: { key: string; id: string } | null = null;

  const failed = (cause: unknown) => error.set(String((cause as Error)?.message || cause));
  const fetchHistory = async () => {
    historyLoading.set(true);
    try {
      history.set(await api.listJdAnalyses(props.resumeId));
    } catch (cause) {
      failed(cause);
    } finally {
      historyLoading.set(false);
    }
  };
  effect(() => {
    if (props.open && tab() === "history") void fetchHistory();
  });
  effect(() => {
    if (!props.open) return;
    void useJournalStore.getState().hydrate();
    // 从投递记录带 JD 进来：打开时一次性消费预填，用户只需点"开始分析"。
    const prefill = useEditorStore.getState().toolPrefill;
    if (!prefill) return;
    jobDescription.set(prefill.jd || "");
    company.set(prefill.company || "");
    role.set(prefill.role || "");
    sourceApplicationId.set(prefill.applicationId ?? null);
    result.set(null);
    tab.set("new");
    useEditorStore.getState().setToolPrefill(null);
  });

  const clearForm = () => {
    result.set(null);
    jobDescription.set("");
    company.set("");
    role.set("");
    sourceApplicationId.set(null);
    error.set("");
  };
  const close = () => {
    props.onClose();
    clearForm();
    tab.set("new");
    historyDetail.set(null);
  };
  const analyze = async () => {
    if (!jobDescription().trim()) return;
    analyzing.set(true);
    error.set("");
    try {
      result.set((await analyzeJD({ resumeId: props.resumeId, jobDescription: jobDescription(), company: company().trim() || undefined, role: role().trim() || undefined })) as JdAnalysisResult);
      void fetchHistory();
    } catch (cause) {
      error.set((cause as Error)?.message || "Failed to analyze");
    } finally {
      analyzing.set(false);
    }
  };
  // 分析完顺手记一笔投递：JD 与简历已经关联好，只差公司/岗位。
  const recordApplication = async () => {
    const jd = jobDescription().trim();
    const source = sourceApplicationId();
    if (source) useJournalStore.getState().updateApplication(source, { jd });
    else await useJournalStore.getState().createApplication({ resumeId: props.resumeId, jd });
    toast.success(tj("recorded"));
    props.onClose();
    useUIStore.getState().openModal("journal");
  };
  const optimize = () => {
    const current = result();
    if (!current) return;
    const parts: string[] = [];
    if (current.missingKeywords.length > 0) parts.push(`缺失关键词：${current.missingKeywords.join("、")}`);
    if (current.suggestions.length > 0) parts.push(`优化建议：\n${current.suggestions.map((s, i) => `${i + 1}. [${s.section}] "${s.current}" → "${s.suggested}"`).join("\n")}`);
    props.onClose();
    useEditorStore.getState().setPendingAiMessage({
      text: `请根据以下 JD 匹配分析结果优化简历，使其更匹配目标职位：\n\n${parts.join("\n\n")}\n\n请使用工具准备可审阅的改写提案，仅在事实支持时使用准确的岗位术语，不编造，不自动写入。`,
      resumeId: props.resumeId,
    });
    useEditorStore.getState().setRightPaneTab("ai");
  };
  // 派生一份面向该 JD 的定向稿：基础简历保持通用，投递用的稿可以大胆裁剪。
  const deriveTailored = async () => {
    if (!result() || deriving()) return;
    if (hasUnsaved("resume")) return useUnsavedStore.getState().ask(() => void deriveTailored(), "required", "resume");
    deriving.set(true);
    try {
      const values = {
        sourceResumeId: props.resumeId,
        title: `${(company() || useResumeStore.getState().currentResume?.title || "简历").slice(0, 120)} · ${(role() || "岗位定向").slice(0, 60)}`,
        goal: "根据这份岗位要求调整相关经历与表达",
        company: company().trim(),
        role: role().trim(),
        jobDescription: jobDescription().trim(),
      };
      const key = JSON.stringify(values);
      if (deriveRequest?.key !== key) deriveRequest = { key, id: crypto.randomUUID() };
      const id = await deriveResumeWorkspace({ ...values, requestId: deriveRequest.id });
      props.onClose();
      navigate({ name: "editor", id });
    } catch (cause) {
      logError(tj("deriveFailed"), String((cause as Error)?.message || cause).slice(0, ERROR_LIMIT));
    } finally {
      deriving.set(false);
    }
  };
  const openHistory = async (id: string) => {
    detailLoading.set(true);
    try {
      const data = await api.getJdAnalysis(id);
      if (data?.result) historyDetail.set({ result: typeof data.result === "string" ? JSON.parse(data.result) : data.result, jobDescription: data.jobDescription || "" });
    } catch (cause) {
      failed(cause);
    } finally {
      detailLoading.set(false);
    }
  };
  const removeHistory = async (id: string) => {
    if (!(await confirm({ title: tj("deleteConfirm"), description: tj("deleteConfirmDesc"), confirmLabel: t("common.delete"), cancelLabel: t("common.cancel"), destructive: true }))) return;
    try {
      await api.deleteJdAnalysis(id);
      history.update((items) => items.filter((item) => item.id !== id));
      historyDetail.set(null);
    } catch (cause) {
      failed(cause);
    }
  };
  const actionable = () => !!result() && (result()!.suggestions.length > 0 || result()!.missingKeywords.length > 0);
  // 底部操作随内容换形态（与原界面一致）：填写时紧跟表单；有结果或历史记录时独立成区；历史为空或加载中时没有。
  const spacing = () => {
    if (tab() === "new") return result() ? SECTIONED_DIALOG : FORM_DIALOG;
    return historyDetail() || detailLoading() || (!historyLoading() && history().length > 0) ? SECTIONED_DIALOG : BARE_DIALOG;
  };

  return (
    <Dialog
      class={spacing().class}
      footerClass={spacing().footerClass}
      open={props.open}
      width={672}
      title={tj("title")}
      description={tj("description")}
      closeLabel={tj("close")}
      onClose={close}
      footer={
        <If when={spacing() !== BARE_DIALOG}>
          <View class="flex-1 flex-row flex-wrap justify-end gap-2">
            <Button variant="outline" onPress={close}>
              {tj("close")}
            </Button>
            <If when={tab() === "new"}>
              <If
                when={result()}
                else={
                  <Button testID="jd-analyze" variant="primary" icon={analyzing() ? "loaderCircle" : undefined} disabled={analyzing() || !jobDescription().trim()} onPress={() => void analyze()}>
                    {analyzing() ? tj("analyzing") : tj("analyze")}
                  </Button>
                }
              >
                <Button variant="outline" icon="rotateCcw" onPress={clearForm}>
                  {tj("analyzeAgain")}
                </Button>
                <Button variant="outline" icon="bookOpenCheck" onPress={() => void recordApplication()}>
                  {sourceApplicationId() ? tj("recordApplicationUpdate") : tj("recordApplication")}
                </Button>
                <If when={actionable()}>
                  <Button variant="outline" icon={deriving() ? "loaderCircle" : "copyPlus"} disabled={deriving()} onPress={() => void deriveTailored()}>
                    {tj("deriveTailored")}
                  </Button>
                  <Button variant="primary" icon="wandSparkles" onPress={optimize}>
                    {tj("optimize")}
                  </Button>
                </If>
              </If>
            </If>
          </View>
        </If>
      }
    >
      <View class="pt-3">
        <Tabs
          label={tj("title")}
          value={tab()}
          options={[
            { value: "new", label: tj("newAnalysis") },
            { value: "history", label: history().length > 0 ? `${tj("historyTab")} · ${history().length}` : tj("historyTab") },
          ]}
          onChange={tab.set}
        />
      </View>
      <Scroll class="min-h-0 shrink">
        <If when={tab() === "new"}>
          <Reveal>
            <If
              when={result()}
              else={
                <View class="gap-4 py-4">
                  <ApplicationContextPicker
                    resumeId={props.resumeId}
                    value={sourceApplicationId()}
                    onChoose={(application) => {
                      sourceApplicationId.set(application.id);
                      company.set(application.company);
                      role.set(application.role);
                      jobDescription.set(application.jd);
                    }}
                  />
                  <Disclosure contentClass="" title="公司与岗位（可选）" open={targetOpen() || !!company() || !!role()} onToggle={() => targetOpen.update((open) => !open)}>
                    <View class="grid grid-cols-2 gap-2">
                      <View class="gap-0.5">
                        <Text class="text-xs text-app-text-muted">{tj("company")}</Text>
                        <Input label={tj("company")} value={company()} onChange={company.set} />
                      </View>
                      <View class="gap-0.5">
                        <Text class="text-xs text-app-text-muted">{tj("role")}</Text>
                        <Input label={tj("role")} value={role()} onChange={role.set} />
                      </View>
                    </View>
                  </Disclosure>
                  <Textarea testID="jd-text" class="h-[200px]" placeholder={tj("placeholder")} value={jobDescription()} disabled={analyzing()} onChange={jobDescription.set} />
                  <If when={error()}>
                    <FailureNotice message={error()} />
                  </If>
                </View>
              }
            >
              <ResultView result={result()!} jobDescription={jobDescription()} />
              <If when={error()}>
                <FailureNotice class="mb-4" message={error()} />
              </If>
            </If>
          </Reveal>
        </If>
        <If when={tab() === "history"}>
          <Reveal>
            <If when={error()}>
              <FailureNotice class="mt-4" message={error()} />
            </If>
            <If
              when={historyDetail()}
              else={
                <If
                  when={!historyLoading() && !detailLoading()}
                  else={
                    <View class="items-center justify-center gap-2 py-12">
                      <Icon name="loaderCircle" size={24} color="app-accent" />
                      <Text class="text-sm text-app-text-muted">{tj("loadingHistory")}</Text>
                    </View>
                  }
                >
                  <If
                    when={history().length > 0}
                    else={
                      <View class="items-center justify-center gap-3 py-12">
                        <Icon name="fileSearch" size={48} color="app-text-muted" />
                        <Text class="text-sm text-app-text-muted">{tj("noHistory")}</Text>
                      </View>
                    }
                  >
                    <View class="gap-2.5 py-4">
                      <Each of={history()} key={(item) => item.id}>
                        {(item, index) => (
                          <View class="flex-row items-center gap-1 rounded-lg border border-app-border bg-app-surface hover:bg-app-surface-muted/50">
                            <BaseButton onPress={() => void openHistory(item().id)} class="min-w-0 flex-1 flex-row items-center gap-3 p-3 focus:outline-2 focus:outline-app-accent">
                              <View class="flex-row items-center gap-1">
                                <ScoreCircle score={item().overallScore} size="sm" />
                                <ScoreTrend current={item().overallScore} previous={history()[index() + 1]?.overallScore} />
                              </View>
                              <View class="min-w-0 flex-1">
                                <View class="flex-row items-center gap-2">
                                  <Text class="text-xs text-app-text-muted">{formatCheckDate(item().createdAt)}</Text>
                                  <Badge>{`ATS ${item().atsScore}`}</Badge>
                                </View>
                                <Text class="mt-0.5 truncate text-sm text-app-text-secondary">{item().jobDescription}</Text>
                              </View>
                            </BaseButton>
                            <Button variant="ghost" size="icon-sm" icon="trash2" label={t("common.delete")} class="mr-2" onPress={() => void removeHistory(item().id)} />
                          </View>
                        )}
                      </Each>
                    </View>
                  </If>
                </If>
              }
            >
              <View class="pt-2">
                <Button variant="ghost" size="sm" icon="chevronLeft" class="-ml-2 self-start" onPress={() => historyDetail.set(null)}>
                  {tj("historyTab")}
                </Button>
              </View>
              <ResultView result={historyDetail()!.result} jobDescription={historyDetail()!.jobDescription} />
            </If>
          </Reveal>
        </If>
      </Scroll>
    </Dialog>
  );
}
