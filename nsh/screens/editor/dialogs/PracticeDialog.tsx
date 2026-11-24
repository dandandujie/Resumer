import { effect, Scroll, signal, Text, View, windowSize } from "nsh";
import * as api from "../../../lib/api";
import { practiceRewrite, practiceTargets, targetKey } from "../../../lib/interview-practice";
import { plainText } from "../../../lib/resume-text";
import { generateId } from "../../../lib/utils";
import { assertUnchanged, validateWorkspaceFields } from "../../../lib/workspace-actions";
import { useEditorStore } from "../../../stores/editor-store";
import { useJournalStore } from "../../../stores/journal-store";
import { useResumeStore } from "../../../stores/resume-store";
import { useSettingsStore } from "../../../stores/settings-store";
import { useUIStore } from "../../../stores/ui-store";
import type { PracticeAction, PracticeReview, PracticeSession } from "../../../types/practice";
import { Button, TextAction } from "../../../ui/Button";
import { Disclosure } from "../../../ui/Controls";
import { Input, Select, Textarea } from "../../../ui/Field";
import { Reveal } from "../../../ui/Motion";
import { Dialog } from "../../../ui/Overlay";
import { PAGE_SCROLLBAR } from "../../../ui/Scrollbars";
import { toast } from "../../../ui/Toast";
import { WorkspaceAssistant } from "../../ai/WorkspaceAssistant";
import { FINDING_KIND, PracticeReviewRow } from "../../practice/Reviews";

type Context = PracticeSession["context"];
const EMPTY_CONTEXT: Context = { company: "", role: "", round: "", jd: "", focus: "" };
const NONE = "";
const ANSWER_LIMIT = 12000;
const TARGET_PREVIEW = 36;
const REVIEW_FILTERS = { open: "待复习", mastered: "已掌握", all: "全部来源" } as const;
const CONTEXT_LABELS = { company: "公司", role: "岗位", round: "轮次" } as const;
const message = (cause: unknown) => String((cause as Error)?.message || cause);

function FieldLabel(props: { children: string }) {
  return <Text class="text-xs text-app-text">{props.children}</Text>;
}

/** 经历练习：围绕简历里的一段经历逐题问答，结束后生成复盘、待复习项与可审阅的改写。 */
export function PracticeDialog(props: { open: boolean; onClose: () => void }) {
  const resume = () => useResumeStore().currentResume;
  const configured = () => Boolean(useSettingsStore().aiApiKey.trim() && useSettingsStore().aiBaseURL.trim());
  const context = signal<Context>({ ...EMPTY_CONTEXT });
  const applicationId = signal(NONE);
  const targetId = signal(NONE);
  const sessions = signal<PracticeSession[]>([]);
  const session = signal<PracticeSession | null>(null);
  const reviews = signal<PracticeReview[]>([]);
  const tab = signal<"practice" | "review">("practice");
  const input = signal("");
  const busy = signal(false);
  const error = signal("");
  const loading = signal(false);
  const reviewFilter = signal<keyof typeof REVIEW_FILTERS>("open");
  const draftId = signal<string | null>(null);
  const draftPreview = signal<api.KnowledgeDraft | null>(null);
  const rewrite = signal(false);
  const open = signal({ saved: false, version: false, adjust: false, target: false, ai: false });
  const evidence = signal<string | null>(null);
  let initializedResume: string | null = null;
  let operating = false;
  // 失败重试沿用同一请求标识，核心据此去重。
  let retry: { id: string; action: PracticeAction; answer: string } | null = null;
  let startId: { id: string; fingerprint: string } | null = null;
  const answerDrafts = new Map<string, string>();
  let loadRequest = 0;

  const targets = () => practiceTargets(resume()?.sections || []);
  const availableApplications = () => useJournalStore().applications.filter((a) => a.resumeId === resume()?.id);
  const toggle = (key: keyof ReturnType<typeof open>) => open.update((value) => ({ ...value, [key]: !value[key] }));
  const openAiSettings = () => {
    useUIStore.getState().setSettingsTab("ai");
    useUIStore.getState().openModal("settings");
  };
  const refresh = async () => {
    const current = useResumeStore.getState().currentResume;
    if (!current) return;
    const [next, items] = await Promise.all([api.practiceList(current.id), api.practiceReviewList(current.id)]);
    sessions.set(next);
    reviews.set(items);
  };

  effect(() => {
    const current = props.open ? useResumeStore.getState().currentResume : null;
    if (!current) return;
    const request = ++loadRequest;
    loading.set(true);
    error.set("");
    draftId.set(null);
    rewrite.set(false);
    const prefill = useEditorStore.getState().toolPrefill;
    const fresh = initializedResume !== current.id || !!prefill;
    const selected = prefill?.practiceTarget;
    if (fresh) {
      session.set(null);
      input.set("");
      context.set({ company: prefill?.company || "", role: prefill?.role || "", round: prefill?.round || "", jd: prefill?.jd || "", focus: prefill?.focus || "" });
      applicationId.set(prefill?.applicationId || NONE);
      targetId.set(selected ? targetKey(selected) : NONE);
      startId = null;
    }
    initializedResume = current.id;
    useEditorStore.getState().setToolPrefill(null);
    const previous = session();
    Promise.all([api.practiceList(current.id), api.practiceReviewList(current.id)])
      .then(([next, items]) => {
        if (request !== loadRequest) return;
        sessions.set(next);
        reviews.set(items);
        const restored = prefill?.practiceSessionId
          ? next.find((s) => s.id === prefill.practiceSessionId)
          : !fresh
            ? next.find((s) => s.id === previous?.id)
            : !selected
              ? next.find((s) => s.status === "in_progress" && (!prefill?.applicationId || s.applicationId === prefill.applicationId))
              : undefined;
        if (!restored) return;
        session.set(restored);
        input.set(answerDrafts.get(restored.id) || "");
      })
      .catch((cause) => request === loadRequest && error.set(message(cause)))
      .finally(() => request === loadRequest && loading.set(false));
  });

  const run = async (work: () => Promise<void>) => {
    if (operating) return;
    operating = true;
    busy.set(true);
    error.set("");
    try {
      await work();
    } catch (cause) {
      error.set(message(cause));
    } finally {
      operating = false;
      busy.set(false);
    }
  };
  /** 结果回来时用户可能已换了简历或关了对话框：那时不再写入界面。 */
  const persistSession = (next: PracticeSession) => {
    if (useResumeStore.getState().currentResume?.id !== next.resumeId || useUIStore.getState().activeModal !== "interview") return false;
    session.set(next);
    sessions.update((list) => [next, ...list.filter((s) => s.id !== next.id)]);
    return true;
  };
  const start = () =>
    void run(async () => {
      const current = useResumeStore.getState().currentResume;
      if (!current) return;
      // 练习以已保存的事实为依据：先落盘，核心再生成不可变的版本快照。
      await useResumeStore.getState().flushPendingSave();
      if (applicationId()) await useJournalStore.getState().flushApplication(applicationId());
      const fingerprint = JSON.stringify([current.id, applicationId(), context(), targetId()]);
      const id = startId?.fingerprint === fingerprint ? startId.id : generateId();
      startId = { id, fingerprint };
      const next = await api.practiceStart({ id, resumeId: current.id, applicationId: applicationId() || null, context: context(), target: targets().find((target) => targetKey(target) === targetId()) || null });
      startId = null;
      if (!persistSession(next)) return;
      input.set("");
      draftId.set(null);
      rewrite.set(false);
    });
  const submit = (action: PracticeAction) =>
    void run(async () => {
      const current = session();
      if (!current) return;
      const answer = action === "skip" ? "" : input().trim();
      const requestId = retry?.action === action && retry.answer === answer ? retry.id : generateId();
      retry = { id: requestId, action, answer };
      if (!persistSession(await api.practiceStep({ id: current.id, expectedRevision: current.revision, requestId, action, answer }))) return;
      retry = null;
      input.set("");
      answerDrafts.delete(current.id);
    });
  const summarize = async (current: PracticeSession) => {
    if (persistSession(await api.practiceSummarize(current.id, current.revision))) await refresh();
  };
  const finish = () =>
    void run(async () => {
      const current = session();
      if (!current) return;
      const next = await api.practiceFinish(current.id, current.revision);
      if (!persistSession(next)) return;
      try {
        await summarize(next);
      } catch (cause) {
        error.set(`问答已完整保存，复盘生成失败，可重试：${message(cause)}`);
      }
    });
  const selectSession = (next: PracticeSession) => {
    session.set(next);
    input.set(answerDrafts.get(next.id) || "");
    draftId.set(null);
    rewrite.set(false);
    retry = null;
    tab.set("practice");
  };
  const newPractice = (previous?: PracticeSession) => {
    retry = null;
    if (previous) {
      context.set(previous.context);
      applicationId.set(previous.applicationId || NONE);
      const target = targets().find((item) => previous.target && targetKey(item) === targetKey(previous.target));
      targetId.set(target ? targetKey(target) : NONE);
    }
    session.set(null);
    input.set("");
    draftId.set(null);
    rewrite.set(false);
    startId = null;
    tab.set("practice");
  };
  const applyRewrite = () => {
    const current = useResumeStore.getState().currentResume;
    if (!session() || !current) return;
    try {
      const patch = practiceRewrite(current, session()!);
      useEditorStore.getState().pushSnapshot(useResumeStore.getState().sections);
      useResumeStore.getState().updateSection(patch.sectionId, patch.content);
      rewrite.set(false);
      toast.success("已采纳到当前草稿，请核对后保存；可撤销");
    } catch (cause) {
      error.set(message(cause));
    }
  };
  const prepareWiki = () =>
    void run(async () => {
      if (!session()) return;
      const result = await api.practiceWikiPrepare(session()!.id);
      draftId.set(result.id);
      const draft = (await api.knowledgeDrafts()).find((item) => item.id === result.id);
      if (!draft) throw Error("未能读取提案，请稍后到知识库审阅");
      draftPreview.set(draft);
      toast.success("复习提案已保存在本机，稍后也可在知识库审阅");
    });
  const applyAssistant = async (actions: api.WorkspaceAction[], base: unknown) => {
    if (operating) throw Error("练习正在处理中");
    const { company, role, round, jd, focus } = base as Context;
    assertUnchanged({ company, role, round, jd, focus }, context());
    const next = { ...context() };
    for (const action of actions) {
      validateWorkspaceFields(action);
      if (action.kind !== "mock") throw Error("不是练习设置");
      for (const [key, value] of Object.entries(action.fields)) if (key in next) next[key as keyof Context] = String(value);
    }
    context.set(next);
  };
  const visibleReviews = () => reviews().filter((item) => reviewFilter() === "all" || item.status === reviewFilter());
  const headline = () => {
    const where = [context().company, context().role, context().round].filter(Boolean);
    return (targets().find((target) => targetKey(target) === targetId())?.label || "围绕整份简历") + (where.length ? ` · ${where.join(" · ")}` : "");
  };

  return (
    <Dialog open={props.open} width={1024} height={windowSize().height * 0.9} class="gap-3 p-4" title="模拟面试 · 经历练习" description="从一段你熟悉的经历聊起。可以慢慢想、跳过问题，也可以随时停下来。" closeLabel="关闭" onClose={props.onClose}>
      <View class="shrink-0 flex-row flex-wrap items-center gap-2">
        <Button size="sm" variant={tab() === "practice" ? "selected" : "outline"} onPress={() => tab.set("practice")}>
          练习与复盘
        </Button>
        <Button size="sm" icon="bookOpenCheck" variant={tab() === "review" ? "selected" : "outline"} onPress={() => tab.set("review")}>
          {`待复习 · ${reviews().filter((item) => item.status === "open").length}`}
        </Button>
        <Button size="sm" variant="ghost" disabled={busy()} onPress={() => newPractice()}>
          新建练习
        </Button>
        <Button size="sm" variant="ghost" disabled={busy()} onPress={() => useUIStore.getState().openModal("interview-free")}>
          自由对话面试
        </Button>
      </View>
      <If when={!configured()}>
        <View class="shrink-0 flex-row flex-wrap items-center gap-2">
          <Text class="text-xs text-app-text-muted">练习依据可先保存在本机。继续问答需要连接 AI。</Text>
          <View class="h-8 justify-center px-3">
            <TextAction onPress={openAiSettings}>连接 AI</TextAction>
          </View>
        </View>
      </If>
      <If when={error()}>
        <View class="shrink-0 rounded-lg border border-destructive/30 p-2">
          <Text role="alert" class="text-xs text-destructive">
            {error()}
          </Text>
        </View>
      </If>
      <If when={loading()}>
        <View class="p-6"><Text class="text-sm text-app-text-muted">正在读取本机练习…</Text></View>
      </If>
      <If when={!loading() && tab() === "review"}>
        <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 flex-1">
          <View class="gap-3">
            <View class="flex-row flex-wrap gap-2">
              <Each of={Object.keys(REVIEW_FILTERS) as (keyof typeof REVIEW_FILTERS)[]}>
                {(value) => (
                  <Button size="sm" variant={reviewFilter() === value() ? "selected" : "outline"} onPress={() => reviewFilter.set(value())}>
                    {REVIEW_FILTERS[value()]}
                  </Button>
                )}
              </Each>
            </View>
            <Each of={visibleReviews()} key={(item) => `${item.sessionId}:${item.index}:${item.status}`}>
              {(item) => (
                <PracticeReviewRow
                  item={item()}
                  onSaved={refresh}
                  onPractice={() => {
                    const original = sessions().find((s) => s.id === item().sessionId);
                    if (original) newPractice(original);
                  }}
                />
              )}
            </Each>
            <If when={visibleReviews().length === 0}>
              <View class="p-6"><Text class="text-sm text-app-text-muted">这里会收集回答中有依据的知识、表达和事实缺口。完成练习并生成复盘后即可查看。</Text></View>
            </If>
          </View>
        </Scroll>
      </If>
      <If when={!loading() && tab() === "practice"}>
        <View class="min-h-0 flex-1 flex-row gap-3">
          <Scroll scrollbar={PAGE_SCROLLBAR} class="w-64 shrink-0 rounded-lg border border-app-border">
            <View class="gap-3 p-3">
              <If when={sessions().length > 0}>
                <Disclosure tone="app-text" contentClass="gap-1" title={`继续或回看练习 · ${sessions().length}`} open={open().saved} onToggle={() => toggle("saved")}>
                  <View>
                    <FieldLabel>已保存的练习</FieldLabel>
                    <Select
                      label="已保存的练习"
                      value={session()?.id || NONE}
                      disabled={busy()}
                      options={[
                        { value: NONE, label: "新建练习" },
                        ...sessions().map((s) => ({ value: s.id, label: `${s.status === "in_progress" ? "继续" : "回看"} · ${s.target?.label || s.context.role || "综合面试"} · ${new Date(s.createdAt * 1000).toLocaleDateString()}` })),
                      ]}
                      onChange={(id) => {
                        const next = sessions().find((s) => s.id === id);
                        if (next) selectSession(next);
                        else newPractice();
                      }}
                    />
                  </View>
                </Disclosure>
              </If>
              <If
                when={session()}
                else={
                  <>
                    <Text class="text-xs leading-6 text-app-text-muted">{headline()}</Text>
                    {context().focus ? <Text class="text-xs leading-6 text-app-text">{`练习重点 · ${context().focus}`}</Text> : null}
                    <Disclosure tone="app-text" titleClass="font-medium" title="调整练习内容与方向" open={open().adjust} onToggle={() => toggle("adjust")}>
                      <View>
                        <FieldLabel>练习内容</FieldLabel>
                        <Select
                          label="练习内容"
                          value={targetId()}
                          disabled={busy()}
                          options={[{ value: NONE, label: "围绕整份简历" }, ...targets().map((target) => ({ value: targetKey(target), label: `${target.label} · ${plainText(target.text).slice(0, TARGET_PREVIEW)}` }))]}
                          onChange={targetId.set}
                        />
                      </View>
                      <View>
                        <FieldLabel>关联投递（可选）</FieldLabel>
                        <Select
                          label="关联投递（可选）"
                          value={applicationId()}
                          disabled={busy()}
                          options={[{ value: NONE, label: "不关联" }, ...availableApplications().map((app) => ({ value: app.id, label: `${app.company} · ${app.role}` }))]}
                          onChange={(id) => {
                            applicationId.set(id);
                            const app = availableApplications().find((item) => item.id === id);
                            if (app) context.update((value) => ({ ...value, company: app.company, role: app.role, jd: app.jd }));
                          }}
                        />
                      </View>
                      <View>
                        <FieldLabel>练习重点（可选）</FieldLabel>
                        <Textarea value={context().focus} disabled={busy()} placeholder="例如：重点追问项目取舍" onChange={(focus) => context.update((value) => ({ ...value, focus }))} />
                      </View>
                      <Disclosure tone="app-text" contentClass="mt-2 gap-2" title="公司、岗位与 JD（可选）" open={open().target} onToggle={() => toggle("target")}>
                        <Each of={["company", "role", "round"] as const}>
                          {(key) => (
                            <View>
                              <FieldLabel>{CONTEXT_LABELS[key()]}</FieldLabel>
                              <Input label={CONTEXT_LABELS[key()]} value={context()[key()]} disabled={busy()} onChange={(value) => context.update((current) => ({ ...current, [key()]: value }))} />
                            </View>
                          )}
                        </Each>
                        <View>
                          <FieldLabel>JD</FieldLabel>
                          <Textarea label="JD" value={context().jd} disabled={busy()} onChange={(jd) => context.update((value) => ({ ...value, jd }))} />
                        </View>
                      </Disclosure>
                    </Disclosure>
                  </>
                }
              >
                {(current) => (
                  <>
                    <Text class="text-xs leading-5 text-app-text-muted">{`本次依据：${current().resumeSnapshot.title} · ${new Date(current().createdAt * 1000).toLocaleString()}`}</Text>
                    <Disclosure contentClass="" title="查看保存的版本" open={open().version} onToggle={() => toggle("version")}>
                      <Text class="text-[10px] text-app-text-muted">{current().resumeVersionId}</Text>
                    </Disclosure>
                    {current().target ? <View class="border-l-2 border-app-border pl-2"><Text class="text-xs leading-5 text-app-text">{plainText(current().target!.text)}</Text></View> : null}
                    <View class="gap-1">
                      <Each of={current().points}>{(point) => <Text class="text-xs text-app-text">{`${current().coveredPoints.includes(point()) ? "✓ 已讲清" : "○ 待验证"} · ${point()}`}</Text>}</Each>
                    </View>
                    <Text class="text-[11px] leading-5 text-app-text-muted">已讲清由回答依据累计；未验证不等于不会。</Text>
                    <If when={current().status === "in_progress"}>
                      <Button size="sm" variant="outline" disabled={busy()} onPress={finish}>
                        结束并生成复盘
                      </Button>
                    </If>
                    <If when={current().status === "done"}>
                      <Button size="sm" variant="outline" disabled={busy()} onPress={() => newPractice(current())}>
                        围绕这条再练一次
                      </Button>
                    </If>
                  </>
                )}
              </If>
              <If when={configured()}>
                <Disclosure contentClass="mt-2 gap-1" title="AI 设置" open={open().ai} onToggle={() => toggle("ai")}>
                  <Text class="text-xs text-app-text-muted">{useSettingsStore().aiModel}</Text>
                  <TextAction onPress={openAiSettings}>切换模型</TextAction>
                </Disclosure>
              </If>
            </View>
          </Scroll>
          <View class="min-h-0 min-w-0 flex-1">
            <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 flex-1">
              <View class="gap-4 p-1">
                <If when={!session()}>
                  <Reveal class="gap-2 px-2 py-6">
                    <Text class="text-lg font-medium text-app-text">先聊聊你做过的事</Text>
                    <Text class="text-sm leading-6 text-app-text-muted">不用准备一篇完整答案。先开始，想到哪里说到哪里，我们一次聊一个问题。</Text>
                  </Reveal>
                  <WorkspaceAssistant scope="mock" title="描述你想怎么练" placeholder="例如：按前端二面来练，重点追问我的项目架构" context={() => ({ ...context(), applications: availableApplications() })} onApply={applyAssistant} />
                </If>
                <Each of={session()?.rounds ?? []} key={(round) => round.id}>
                  {(round, index) => (
                    <Reveal class="gap-2 rounded-lg border border-app-border p-3">
                      <Text class="text-xs leading-6 font-medium text-app-text">{`第 ${index() + 1} 轮 · ${round().question}`}</Text>
                      <Text class="text-xs leading-6 text-app-text">
                        <Text class="text-app-text-muted">{`${round().action === "answer" ? "我的回答" : round().action === "clarify" ? "我的疑问" : "跳过本题"}：`}</Text>
                        {round().answer}
                      </Text>
                      <Text class="text-xs leading-6 text-app-text">{round().evaluation.suggestion}</Text>
                      <If when={round().evaluation.evidenceQuotes.length > 0}>
                        <Disclosure titleClass="leading-6" contentClass="gap-1" title="回答依据" open={evidence() === round().id} onToggle={() => evidence.set(evidence() === round().id ? null : round().id)}>
                          <Each of={round().evaluation.evidenceQuotes}>{(quote) => <View class="border-l-2 border-app-border pl-2"><Text class="text-xs leading-6 text-app-text">{quote()}</Text></View>}</Each>
                        </Disclosure>
                      </If>
                    </Reveal>
                  )}
                </Each>
                <If when={session()?.status === "in_progress"}>
                  <View class="rounded-lg bg-app-summary p-3">
                    <Text class="mb-1 text-xs text-app-text-muted">当前问题</Text>
                    <Text testID="practice-question" class="text-sm leading-6 text-app-text">
                      {session()?.pendingQuestion ?? ""}
                    </Text>
                  </View>
                </If>
                <If when={session()?.status === "done" && !session()?.summary}>
                  <View class="items-start gap-2 rounded-lg border border-app-border p-3">
                    <Text class="text-xs text-app-text">问答已完整保存，尚未生成复盘。</Text>
                    <Button size="sm" disabled={busy()} onPress={() => void run(() => summarize(session()!))}>
                      生成 / 重试复盘
                    </Button>
                  </View>
                </If>
                <If when={session()?.summary}>
                  {(summary) => (
                    <Reveal accessibilityLabel="结构化面试复盘" class="gap-3 rounded-lg border border-app-border p-3">
                      <Text class="text-sm font-semibold text-app-text">本次复盘</Text>
                      <Text class="text-xs leading-6 text-app-text">{summary().summary}</Text>
                      <Each of={summary().findings}>
                        {(finding) => (
                          <View class="rounded border border-app-border p-2">
                            <Text class="text-xs leading-6 font-bold text-app-text">{`${FINDING_KIND[finding().kind]} · ${finding().detail}`}</Text>
                            <Text class="text-xs leading-6 text-app-text-muted">{`回答依据：${finding().quote}`}</Text>
                            <Text class="text-xs leading-6 text-app-text">{`准备动作：${finding().nextAction}`}</Text>
                          </View>
                        )}
                      </Each>
                      <Text class="text-xs leading-6 font-medium text-app-text">{`下一步：${summary().nextAction}`}</Text>
                      <View class="flex-row flex-wrap gap-2">
                        <Button size="sm" variant="outline" onPress={() => tab.set("review")}>
                          查看待复习清单
                        </Button>
                        <If when={summary().rewriteSuggestion}>
                          <Button size="sm" variant="outline" onPress={() => rewrite.update((value) => !value)}>
                            审阅经历改写
                          </Button>
                        </If>
                        <Button size="sm" variant="outline" disabled={busy()} onPress={prepareWiki}>
                          生成 Wiki 复习提案
                        </Button>
                      </View>
                      <If when={rewrite()}>
                        <View class="items-start gap-2 rounded border border-app-border p-3">
                          <Text class="text-xs leading-6 text-app-text-muted">{`原文：${plainText(session()?.target?.text || "")}`}</Text>
                          <Text class="text-xs leading-6 text-app-text">{`建议：${plainText(summary().rewriteSuggestion)}`}</Text>
                          <Text class="text-xs leading-6 text-app-text-muted">请核对职责、技术与数字，采纳后进入当前草稿。</Text>
                          <Button size="sm" onPress={applyRewrite}>
                            采纳这条改写
                          </Button>
                        </View>
                      </If>
                      <If when={draftId() && draftPreview()}>
                        <View class="items-start gap-2 rounded border border-app-border p-3">
                          <Each of={draftPreview()?.payload.pages ?? []} key={(page) => page.path}>
                            {(page) => (
                              <View class="gap-1 self-stretch">
                                <Text class="text-xs font-medium text-app-text">{`待写入页面：${page().title}`}</Text>
                                <Text class="text-xs text-app-text-muted">{page().path}</Text>
                                <View class="rounded bg-app-field p-3"><Text class="text-xs leading-6 text-app-text">{page().body}</Text></View>
                              </View>
                            )}
                          </Each>
                          <Text class="text-xs leading-6 text-app-text">提案将保存本次经历、回答依据、复习动作和笔记。采纳后写入 Wiki；也可稍后在知识库查看。</Text>
                          <Button
                            size="sm"
                            disabled={busy()}
                            onPress={() =>
                              void run(async () => {
                                await api.knowledgeApplyDraft(draftId()!);
                                draftId.set(null);
                                toast.success("复习页已写入 Wiki");
                              })
                            }
                          >
                            采纳到 Wiki
                          </Button>
                        </View>
                      </If>
                    </Reveal>
                  )}
                </If>
              </View>
            </Scroll>
            <If when={!session()}>
              <View class="mt-2 shrink-0 border-t border-app-border pt-3">
                <Button testID="practice-start" class="w-full" variant="primary" icon={busy() ? "loaderCircle" : "play"} disabled={busy() || !resume()} onPress={start}>
                  {useResumeStore().isDirty ? "保存简历并开始" : "开始练习"}
                </Button>
                <Text class="mt-2 text-[11px] text-app-text-muted">开始后保存本次依据，每轮自动留存；不需要先填写公司或 JD。</Text>
              </View>
            </If>
            <If when={session()?.status === "in_progress"}>
              <View class="mt-2 shrink-0 gap-2 border-t border-app-border pt-3">
                <Textarea
                  testID="practice-answer"
                  label="练习回答或疑问"
                  class="min-h-[84px]"
                  value={input()}
                  disabled={busy()}
                  placeholder="像平时聊天一样说说当时的做法，不用一次讲完整"
                  onChange={(value) => {
                    const next = value.slice(0, ANSWER_LIMIT);
                    input.set(next);
                    answerDrafts.set(session()!.id, next);
                  }}
                />
                <View class="flex-row flex-wrap gap-2">
                  <Button size="sm" variant="primary" icon={busy() ? "loaderCircle" : "send"} disabled={busy() || !input().trim()} onPress={() => submit("answer")}>
                    提交回答
                  </Button>
                  <Button size="sm" variant="outline" disabled={busy() || !input().trim()} onPress={() => submit("clarify")}>
                    解释我的疑问
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy()} onPress={() => submit("skip")}>
                    跳过这题
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy()} onPress={finish}>
                    结束并复盘
                  </Button>
                </View>
              </View>
            </If>
          </View>
        </View>
      </If>
    </Dialog>
  );
}
