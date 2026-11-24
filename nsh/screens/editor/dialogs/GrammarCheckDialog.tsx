import { effect, Scroll, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import { checkGrammar } from "../../../lib/ai/client-ai-service";
import * as api from "../../../lib/api";
import { useEditorStore } from "../../../stores/editor-store";
import { Badge, type BadgeTone, ScoreCircle } from "../../../ui/Badge";
import { Button } from "../../../ui/Button";
import { cn } from "../../../lib/utils";
import { Tabs } from "../../../ui/Controls";
import { Icon } from "../../../ui/Icon";
import { Reveal } from "../../../ui/Motion";
import { BARE_DIALOG, confirm, Dialog, FORM_DIALOG, SECTIONED_DIALOG } from "../../../ui/Overlay";

interface GrammarIssue {
  sectionId: string;
  sectionTitle: string;
  severity: "high" | "medium" | "low";
  type: "grammar" | "weak_verb" | "vague" | "quantify" | "spelling";
  original: string;
  suggestion: string;
}
interface GrammarCheckResult {
  issues: GrammarIssue[];
  summary: string;
  score: number;
}
interface HistoryItem {
  id: string;
  score: number;
  issueCount: number;
  createdAt: string | number;
}

const tg = (key: string, values?: Record<string, unknown>) => t(`grammarCheck.${key}`, values);
const SEVERITY: Record<GrammarIssue["severity"], { tone: BadgeTone; label: string }> = {
  high: { tone: "danger", label: "severityHigh" },
  medium: { tone: "warning", label: "severityMedium" },
  low: { tone: "info", label: "severityLow" },
};
const TYPE_LABEL: Record<GrammarIssue["type"], string> = {
  grammar: "typeGrammar",
  weak_verb: "typeWeakVerb",
  vague: "typeVague",
  quantify: "typeQuantify",
  spelling: "typeSpelling",
};

export const formatCheckDate = (value: string | number) =>
  (typeof value === "number" ? new Date(value * 1000) : new Date(value)).toLocaleDateString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** 与上一次相比的分数走向。 */
export function ScoreTrend(props: { current: number; previous?: number }) {
  if (props.previous === undefined) return null;
  const diff = props.current - props.previous;
  return diff > 0 ? <Icon name="arrowUp" size={14} color="app-text-secondary" /> : diff < 0 ? <Icon name="arrowDown" size={14} color="app-status-danger" /> : <Icon name="minus" size={14} color="app-text-muted" />;
}

/** 检查或分析失败时的提示条（JD 匹配共用）。 */
export function FailureNotice(props: { message: string; class?: string }) {
  return (
    <View role="alert" class={cn("flex-row items-center gap-2 rounded-md bg-app-status-danger/10 px-3 py-2", props.class)}>
      <Icon name="triangleAlert" size={16} color="app-status-danger" />
      <Text class="shrink text-sm text-app-status-danger">{props.message}</Text>
    </View>
  );
}

function ResultView(props: { result: GrammarCheckResult }) {
  return (
    <View class="gap-6 py-4">
      <View class="items-center justify-center rounded-xl border border-app-border bg-app-surface-muted/50 py-5">
        <ScoreCircle score={props.result.score} label={tg("score")} />
      </View>
      <View class="gap-2">
        <Text class="text-sm font-semibold text-app-text">{tg("summary")}</Text>
        <Text class="text-sm leading-relaxed text-app-text-secondary">{props.result.summary}</Text>
      </View>
      <If when={props.result.issues.length > 0} else={<Text class="py-6 text-center text-sm text-app-text-muted">{tg("noIssues")}</Text>}>
        <View class="gap-3">
          <Text class="text-sm font-semibold text-app-text">{`${tg("issues")} (${props.result.issues.length})`}</Text>
          <View class="gap-2.5">
            <Each of={props.result.issues}>
              {(issue) => (
                <View class="gap-2 rounded-lg border border-app-border bg-app-surface p-3.5">
                  <View class="flex-row flex-wrap items-center gap-1.5">
                    <Badge>{issue().sectionTitle}</Badge>
                    <Badge tone={SEVERITY[issue().severity]?.tone ?? "info"}>{tg(SEVERITY[issue().severity]?.label ?? "severityLow")}</Badge>
                    <Badge>{tg(TYPE_LABEL[issue().type] ?? "typeGrammar")}</Badge>
                  </View>
                  <View class="gap-1.5">
                    <View>
                      <Text class="text-xs font-medium text-app-text-muted">{tg("original")}</Text>
                      <Text class="text-sm text-app-text-muted line-through">{issue().original}</Text>
                    </View>
                    <View>
                      <Text class="text-xs font-medium text-app-accent">{tg("suggestion")}</Text>
                      <Text class="text-sm font-medium text-app-text">{issue().suggestion}</Text>
                    </View>
                  </View>
                </View>
              )}
            </Each>
          </View>
        </View>
      </If>
    </View>
  );
}

export function GrammarCheckDialog(props: { open: boolean; resumeId: string; onClose: () => void }) {
  const checking = signal(false);
  const result = signal<GrammarCheckResult | null>(null);
  const error = signal("");
  const tab = signal<"new" | "history">("new");
  const history = signal<HistoryItem[]>([]);
  const historyLoading = signal(false);
  const historyDetail = signal<GrammarCheckResult | null>(null);
  const detailLoading = signal(false);

  const fetchHistory = async () => {
    historyLoading.set(true);
    try {
      history.set(await api.listGrammarChecks(props.resumeId));
    } catch (cause) {
      error.set(String((cause as Error)?.message || cause));
    } finally {
      historyLoading.set(false);
    }
  };
  effect(() => {
    if (props.open && tab() === "history") void fetchHistory();
  });

  const check = async () => {
    result.set(null);
    checking.set(true);
    error.set("");
    try {
      result.set((await checkGrammar({ resumeId: props.resumeId })) as GrammarCheckResult);
      void fetchHistory();
    } catch (cause) {
      error.set((cause as Error)?.message || "Failed to check grammar");
    } finally {
      checking.set(false);
    }
  };
  const close = () => {
    props.onClose();
    result.set(null);
    error.set("");
    tab.set("new");
    historyDetail.set(null);
  };
  const fixAll = () => {
    const issues = result()?.issues ?? [];
    if (issues.length === 0) return;
    const list = issues.map((issue, i) => `${i + 1}. [${issue.sectionTitle}] "${issue.original}" → "${issue.suggestion}"`).join("\n");
    close();
    useEditorStore.getState().setPendingAiMessage({ text: `请根据以下语法检查结果，逐一修复简历中的问题：\n\n${list}\n\n请使用工具直接修改对应的简历模块内容。`, resumeId: props.resumeId });
    useEditorStore.getState().setRightPaneTab("ai");
  };
  const openHistory = async (id: string) => {
    detailLoading.set(true);
    try {
      const data = await api.getGrammarCheck(id);
      if (data?.result) historyDetail.set(typeof data.result === "string" ? JSON.parse(data.result) : data.result);
    } catch (cause) {
      error.set(String((cause as Error)?.message || cause));
    } finally {
      detailLoading.set(false);
    }
  };
  const removeHistory = async (id: string) => {
    if (!(await confirm({ title: tg("deleteConfirm"), description: tg("deleteConfirmDesc"), confirmLabel: t("common.delete"), cancelLabel: t("common.cancel"), destructive: true }))) return;
    try {
      await api.deleteGrammarCheck(id);
      history.update((items) => items.filter((item) => item.id !== id));
      historyDetail.set(null);
    } catch (cause) {
      error.set(String((cause as Error)?.message || cause));
    }
  };

  // 底部操作随内容换形态（与原界面一致）：尚无结果时紧跟提示；有结果或历史记录时独立成区；历史为空或加载中时没有。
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
      icon="spellCheck"
      title={tg("title")}
      description={tg("description")}
      closeLabel={tg("close")}
      onClose={close}
      footer={
        <If when={spacing() !== BARE_DIALOG}>
          <Button variant="outline" onPress={close}>
            {tg("close")}
          </Button>
          <If when={tab() === "new"}>
            <If
              when={result()}
              else={
                <Button testID="grammar-check" variant="primary" icon={checking() ? "loaderCircle" : undefined} disabled={checking()} onPress={() => void check()}>
                  {checking() ? tg("checking") : tg("check")}
                </Button>
              }
            >
              <Button variant="outline" icon="rotateCcw" onPress={() => void check()}>
                {tg("checkAgain")}
              </Button>
              <If when={result()!.issues.length > 0}>
                <Button variant="primary" icon="wandSparkles" onPress={fixAll}>
                  {tg("fixAll")}
                </Button>
              </If>
            </If>
          </If>
        </If>
      }
    >
      <View class="pt-3">
        <Tabs
          label={tg("title")}
          value={tab()}
          options={[
            { value: "new", label: tg("newCheck") },
            { value: "history", label: history().length > 0 ? `${tg("historyTab")} · ${history().length}` : tg("historyTab") },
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
                  <If when={checking() || !error()}>
                    <View class={`items-center justify-center py-8 ${checking() ? "gap-3" : "gap-4"}`}>
                      <Icon name={checking() ? "loaderCircle" : "spellCheck"} size={checking() ? 32 : 48} color={checking() ? "app-accent" : "app-text-muted"} />
                      <Text class={`text-center text-sm ${checking() ? "font-medium text-app-text-secondary" : "text-app-text-muted"}`}>{checking() ? tg("checking") : tg("description")}</Text>
                    </View>
                  </If>
                  <If when={error()}>
                    <FailureNotice message={error()} />
                  </If>
                </View>
              }
            >
              <ResultView result={result()!} />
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
                      <Text class="text-sm text-app-text-muted">{tg("loadingHistory")}</Text>
                    </View>
                  }
                >
                  <If
                    when={history().length > 0}
                    else={
                      <View class="items-center justify-center gap-3 py-12">
                        <Icon name="spellCheck" size={48} color="app-text-muted" />
                        <Text class="text-sm text-app-text-muted">{tg("noHistory")}</Text>
                      </View>
                    }
                  >
                    <View class="gap-2.5 py-4">
                      <Each of={history()} key={(item) => item.id}>
                        {(item, index) => (
                          <View class="flex-row items-center gap-1 rounded-lg border border-app-border bg-app-surface hover:bg-app-surface-muted/50">
                            <BaseButton onPress={() => void openHistory(item().id)} class="min-w-0 flex-1 flex-row items-center gap-3 p-3 focus:outline-2 focus:outline-app-accent">
                              <View class="flex-row items-center gap-1">
                                <ScoreCircle score={item().score} size="sm" />
                                <ScoreTrend current={item().score} previous={history()[index() + 1]?.score} />
                              </View>
                              <Text class="text-xs text-app-text-muted">{formatCheckDate(item().createdAt)}</Text>
                              <Badge>{tg("issueCountLabel", { count: item().issueCount })}</Badge>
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
                  {tg("historyTab")}
                </Button>
              </View>
              <ResultView result={historyDetail()!} />
            </If>
          </Reveal>
        </If>
      </Scroll>
    </Dialog>
  );
}
