import { cleanup, effect, Scroll, signal, Text, View } from "nsh";
import { localStorage } from "../../lib/local-storage";
import { noteDraftFingerprint } from "../../lib/work-notes";
import * as api from "../../lib/work-notes-api";
import { useSettingsStore } from "../../stores/settings-store";
import { useUIStore } from "../../stores/ui-store";
import { useWorkNotesStore } from "../../stores/work-notes-store";
import type { WorkNote, WorkNoteDraft } from "../../types/work-notes";
import { Button } from "../../ui/Button";
import { Checkbox, Disclosure } from "../../ui/Controls";
import { Input, Select, Textarea } from "../../ui/Field";
import { Reveal } from "../../ui/Motion";
import { EMPTY_STATE } from "../../ui/Overlay";
import { NoteCard } from "./NoteCard";

type EditableBullet = { text: string; selected: boolean };
const PAGE_SIZE = 100;
const MAX_SELECTED = 40;
const QUESTION_LIMIT = 2000;
/** 输入停顿这么久后再查询，避免逐字请求。 */
const SEARCH_DELAY_MS = 180;
const ALL = "__all__";
const MATERIAL_PROMPT = "帮我回顾这些工作片段，分别整理日常职责和有事实依据的特别事件，作为下一份简历的备选素材。";
const message = (cause: unknown) => String((cause as Error)?.message || cause);

/** 找回工作片段：按原话检索、与 AI 一起回想，并把有来源的素材审阅后补入简历。slot 标识一次可延续的回顾。 */
export function NoteRecall(props: {
  slot: string;
  experienceId?: string;
  /** 给出时为“补入简历”模式：采纳前要确认片段确属这段经历。 */
  targetLabel?: string;
  onApply?: (routine: string[], events: string[]) => void;
}) {
  const { slot, experienceId } = props;
  const applying = !!props.onApply;
  const recallOpen = signal(applying);
  const reviewOpen = signal(applying);
  const query = signal("");
  const context = signal("");
  const notes = signal<WorkNote[]>([]);
  const selected = signal<string[]>([]);
  const more = signal(false);
  const loading = signal(true);
  const refresh = signal(0);
  const questionKey = `resumer_note_question:${slot}`;
  const reviewKey = `resumer_note_review:${slot}`;
  const question = signal(localStorage.getItem(questionKey) || "");
  const busy = signal(false);
  const error = signal("");
  const draft = signal<WorkNoteDraft | null>(null);
  const bullets = signal<EditableBullet[]>([]);
  const applied = signal(false);
  const confirmedTarget = signal(false);
  const open = signal({ filters: false, sources: false, materials: applying, quote: -1, full: "" });
  let epoch = 0;
  let alive = true;
  cleanup(() => (alive = false));
  const configured = () => Boolean(useSettingsStore().aiApiKey.trim() && useSettingsStore().aiBaseURL.trim());

  const restore = (value: WorkNoteDraft | null) => {
    draft.set(value);
    applied.set(false);
    confirmedTarget.set(false);
    // 审阅中改过的字句只在提案没变时恢复。
    let edits: EditableBullet[] | undefined;
    try {
      const saved = JSON.parse(localStorage.getItem(reviewKey) || "null");
      if (saved?.fingerprint === noteDraftFingerprint(value) && Array.isArray(saved.bullets) && saved.bullets.length === value?.bullets.length) edits = saved.bullets;
    } catch {
      // 暂存的审阅读不出来：用核心保存的提案。
    }
    bullets.set(edits || value?.bullets.map((b) => ({ text: b.text, selected: true })) || []);
  };
  const reloadDraft = () => api.loadNoteDraft(slot).then((value) => alive && restore(value), (cause) => alive && error.set(message(cause)));
  void reloadDraft();

  let timer: ReturnType<typeof setTimeout> | undefined;
  effect(() => {
    const [text, scope] = [query(), context()];
    useWorkNotesStore().revision;
    refresh();
    const request = ++epoch;
    loading.set(true);
    clearTimeout(timer);
    timer = setTimeout(() => {
      api
        .listNotes(text, scope || null, 0, experienceId || null)
        .then((next) => {
          if (request !== epoch) return;
          notes.set(next);
          more.set(next.length === PAGE_SIZE);
          selected.update((old) => old.filter((id) => next.some((n) => n.id === id)));
        })
        .catch((cause) => request === epoch && error.set(message(cause)))
        .finally(() => request === epoch && loading.set(false));
    }, SEARCH_DELAY_MS);
  });
  cleanup(() => clearTimeout(timer));
  const loadMore = async () => {
    const request = epoch;
    loading.set(true);
    try {
      const next = await api.listNotes(query(), context() || null, notes().length, experienceId || null);
      if (request !== epoch) return;
      notes.update((old) => [...old, ...next]);
      more.set(next.length === PAGE_SIZE);
    } catch (cause) {
      if (request === epoch) error.set(message(cause));
    } finally {
      if (request === epoch) loading.set(false);
    }
  };
  const rememberQuestion = (value: string) => {
    question.set(value.slice(0, QUESTION_LIMIT));
    localStorage.setItem(questionKey, question());
  };
  const compose = async (prompt = question()) => {
    if (busy() || loading() || !notes().length || !prompt.trim()) return;
    if (!configured()) {
      useUIStore.getState().setSettingsTab("ai");
      useUIStore.getState().openModal("settings");
      return;
    }
    const submitted = question();
    busy.set(true);
    error.set("");
    try {
      const value = await api.composeNotes(selected(), prompt, slot, context() || null, query() || null, experienceId || null);
      if (!alive) return;
      restore(value);
      reviewOpen.set(true);
      // 等待期间用户又写了新问题时保留它。
      if (question() === submitted) question.set("");
      if (localStorage.getItem(questionKey) === submitted) localStorage.removeItem(questionKey);
    } catch (cause) {
      if (alive) error.set(message(cause));
    } finally {
      if (alive) busy.set(false);
    }
  };
  const editBullet = (index: number, values: Partial<EditableBullet>) => {
    bullets.update((list) => list.map((b, i) => (i === index ? { ...b, ...values } : b)));
    localStorage.setItem(reviewKey, JSON.stringify({ fingerprint: noteDraftFingerprint(draft()), sourceIds: draft()?.sources.map((n) => n.id), bullets: bullets() }));
  };
  const apply = async () => {
    const current = draft();
    if (!current || !props.onApply || busy() || (props.targetLabel && !confirmedTarget())) return;
    busy.set(true);
    error.set("");
    try {
      await api.validateNoteSources(current.sources);
      const ofKind = (kind: "routine" | "event") => bullets().filter((b, i) => b.selected && current.bullets[i].kind === kind).map((b) => b.text);
      props.onApply(ofKind("routine"), ofKind("event"));
      applied.set(true);
    } catch (cause) {
      error.set(message(cause));
    } finally {
      busy.set(false);
    }
  };
  const toggleSelected = (id: string) => {
    if (selected().includes(id)) selected.update((list) => list.filter((item) => item !== id));
    else if (selected().length < MAX_SELECTED) selected.update((list) => [...list, id]);
    else error.set(`一次先回顾${MAX_SELECTED}条，整理完可以再选。`);
  };
  const toggle = (key: "filters" | "sources" | "materials") => open.update((value) => ({ ...value, [key]: !value[key] }));
  const sourceOf = (id: string) => draft()?.sources.find((n) => n.id === id);
  const contexts = () => useWorkNotesStore().contexts;

  return (
    <View accessibilityLabel="找回工作片段" class="min-w-0 gap-4">
      <View class="flex-row flex-wrap items-center justify-between gap-2">
        <Text class="text-sm font-semibold text-app-text">{applying ? "挑选这段经历的片段" : "留下的片段"}</Text>
        <If when={!applying}>
          <Button testID="recall-toggle" variant="ghost" size="sm" icon="search" onPress={() => recallOpen.update((value) => !value)}>
            {`${recallOpen() ? "收起回顾" : "找回片段"}${!recallOpen() && question().trim() ? " · 有未发送内容" : ""}`}
          </Button>
        </If>
      </View>
      <If when={!recallOpen() && (query() || context() || selected().length > 0)}>
        <View class="flex-row flex-wrap items-center gap-2">
          <Text class="min-w-0 shrink text-xs text-app-text-muted">{`筛选中${context() ? ` · ${context()}` : ""}${query() ? ` · ${query()}` : ""}${selected().length ? ` · 已选${selected().length}条` : ""}`}</Text>
          <Button
            variant="ghost"
            size="xs"
            onPress={() => {
              query.set("");
              context.set("");
              selected.set([]);
            }}
          >
            清除筛选与选择
          </Button>
        </View>
      </If>
      <If when={recallOpen()}>
        <View class="gap-3">
          <View class="rounded-lg border border-app-border bg-app-surface p-3">
            <Textarea testID="recall-question" label="想回顾什么" value={question()} disabled={busy()} placeholder="比如：那次上线出了什么问题，我后来是怎么处理的？" onChange={rememberQuestion} />
            <View class="mt-2 flex-row flex-wrap items-center gap-2">
              <Button variant="primary" size="sm" icon={busy() ? "loaderCircle" : undefined} disabled={busy() || loading() || !notes().length || !question().trim()} onPress={() => void compose()}>
                {configured() ? "一起回想" : "设置 AI"}
              </Button>
              <Button size="sm" disabled={busy() || loading() || !notes().length} onPress={() => void compose(question().trim() ? `${question()}\n${MATERIAL_PROMPT}` : MATERIAL_PROMPT)}>
                整理成简历素材
              </Button>
              <If when={selected().length > 0}>
                <Button size="xs" variant="ghost" onPress={() => selected.set([])}>
                  清除选择
                </Button>
              </If>
              <Text class="text-[10px] text-app-text-muted">{experienceId ? "会从这段经历中找原话，回答附有来源。" : "会从当前范围中找原话，回答附有来源。"}</Text>
            </View>
          </View>
          <Disclosure contentClass="mt-3 gap-2" title={`按原话筛选${query() ? ` · ${query()}` : ""}${context() ? ` · ${context()}` : ""}`} open={open().filters} onToggle={() => toggle("filters")}>
            <View class="flex-row gap-2">
              <Input class="min-w-0 flex-1" icon="search" label="搜索随记原话" value={query()} placeholder="搜索原话，例如：报表、上线、客户" onChange={query.set} />
              <If when={!experienceId}>
                <Select class="w-56" label="筛选工作经历" value={context() || ALL} options={[{ value: ALL, label: "全部工作 / 实习" }, ...contexts().map((c) => ({ value: c, label: c }))]} onChange={(value) => context.set(value === ALL ? "" : value)} />
              </If>
            </View>
          </Disclosure>
          <Text class="text-[11px] text-app-text-muted">{selected().length ? `已选 ${selected().length} 条` : "直接说想找什么就好。也可以勾选片段，限定这次回顾的范围。"}</Text>
        </View>
      </If>
      <If when={error()}>
        <Text role="alert" class="text-xs text-destructive">
          {error()}
        </Text>
      </If>
      <If when={draft()}>
        {(current) => (
          <Reveal testID="note-draft">
            <Disclosure
              class="rounded-lg border border-app-border bg-app-surface p-4"
              size="sm"
              tone="app-text"
              titleClass="font-medium"
              title={`${reviewOpen() ? "一起回想" : "上次的整理"} · ${current().sources.length} 条原话${current().stale ? " · 来源已变化" : ""}`}
              open={reviewOpen()}
              onToggle={() => reviewOpen.update((value) => !value)}
            >
              <Text class="text-[11px] text-app-text-muted">{`来源经历：${[...new Set(current().sources.map((n) => n.context || "未归类"))].join("、")}`}</Text>
              <Text class="text-[11px] text-app-text-muted">{current().question}</Text>
              <Text class="text-sm leading-7 text-app-text">{current().reply}</Text>
              <Disclosure titleClass="text-[11px] leading-6" contentClass="mt-2" title={`查看本次回顾的原话 · ${current().sources.length} 条`} open={open().sources} onToggle={() => toggle("sources")}>
                <Scroll class="max-h-72">
                  <View class="gap-3">
                    <Each of={current().sources} key={(note) => note.id}>
                      {(note) => (
                        <View class="border-l-2 border-app-border pl-3">
                          <Text class="text-[11px] leading-6 text-app-text-muted">{`${note().context || "未归类"} · ${note().occurredOn}`}</Text>
                          <Text class="text-[11px] leading-6 text-app-text-muted">{note().body}</Text>
                        </View>
                      )}
                    </Each>
                  </View>
                </Scroll>
              </Disclosure>
              <If when={current().stale}>
                <Text role="alert" class="text-xs text-destructive">
                  来源已修改，请重新整理。旧提案不能直接采纳。
                </Text>
              </If>
              <If when={current().bullets.length > 0}>
                <Disclosure tone="app-text" titleClass="font-medium" title={`可用的简历素材 · ${current().bullets.length} 条`} open={open().materials} onToggle={() => toggle("materials")}>
                  <Each of={current().bullets}>
                    {(bullet, index) => (
                      <View class="gap-2 border-t border-app-border pt-3">
                        <Checkbox checked={bullets()[index()]?.selected ?? false} disabled={applied()} onChange={(value) => editBullet(index(), { selected: value })}>
                          {bullet().kind === "routine" ? "日常职责 · 补入经历描述" : "特别事件 · 补入亮点"}
                        </Checkbox>
                        <Textarea label={`素材 ${index() + 1}`} value={bullets()[index()]?.text || ""} disabled={applied()} onChange={(text) => editBullet(index(), { text })} />
                        <Disclosure titleClass="text-[11px] leading-6" contentClass="mt-2 gap-2" title={`对照原话 · ${bullet().sources.length} 处引用`} open={open().quote === index()} onToggle={() => open.update((value) => ({ ...value, quote: value.quote === index() ? -1 : index() }))}>
                          <Each of={bullet().sources}>
                            {(source, position) => (
                              <View class="border-l-2 border-app-border pl-3">
                                <Text class="text-[11px] leading-6 text-app-text-muted">{`${sourceOf(source().id)?.context || "未归类"} · ${sourceOf(source().id)?.occurredOn ?? ""}`}</Text>
                                <Text class="text-[11px] leading-6 text-app-text-muted">{source().quote}</Text>
                                <Disclosure
                                  titleClass="text-[11px] leading-6"
                                  contentClass=""
                                  title="完整原话"
                                  open={open().full === `${index()}:${position()}`}
                                  onToggle={() => open.update((value) => ({ ...value, full: value.full === `${index()}:${position()}` ? "" : `${index()}:${position()}` }))}
                                >
                                  <Text class="text-[11px] leading-6 text-app-text-muted">{sourceOf(source().id)?.body ?? ""}</Text>
                                </Disclosure>
                              </View>
                            )}
                          </Each>
                        </Disclosure>
                      </View>
                    )}
                  </Each>
                  <Text class="text-[11px] text-app-text-muted">引用能帮你回忆依据；措辞、个人贡献和数字仍请核对。可以改字，也可以只留在这里。</Text>
                  <If when={applying && props.targetLabel}>
                    <Checkbox multiline class="rounded-md bg-app-surface-muted p-3" checked={confirmedTarget()} disabled={applied()} onChange={confirmedTarget.set}>
                      {`我已核对：选中的片段确实属于「${props.targetLabel}」这段经历。`}
                    </Checkbox>
                  </If>
                  <If when={applying} else={<Text class="text-xs text-app-text-muted">要用到简历里，打开工作经历的“从随记补充”，在那里审阅并采纳。</Text>}>
                    <Button
                      testID="note-apply"
                      variant="primary"
                      size="sm"
                      class="self-start"
                      disabled={busy() || applied() || current().stale || (!!props.targetLabel && !confirmedTarget()) || !bullets().some((b) => b.selected && b.text.trim())}
                      onPress={() => void apply()}
                    >
                      {applied() ? "已补入草稿，可在编辑器撤销" : "将选中素材补入这段经历"}
                    </Button>
                  </If>
                </Disclosure>
              </If>
            </Disclosure>
          </Reveal>
        )}
      </If>
      <If when={loading()}>
        <Text class="text-xs text-app-text-muted">正在找回片段…</Text>
      </If>
      <If when={!loading() && notes().length === 0}>
        <View class={EMPTY_STATE}>
          <Text class="text-center text-sm text-app-text-muted">{query() || context() ? "这次没有找到，换个词或清除筛选试试。" : "还没有片段。写下今天的一件小事，就从这里开始。"}</Text>
        </View>
      </If>
      <View class="gap-3">
        <Each of={notes()} key={(note) => `${note.id}:${note.revision}:${note.analysis ? 1 : 0}`}>
          {(note, index) => (
            <NoteCard
              note={note()}
              selectionVisible={recallOpen()}
              showReply={!applying && index() === 0}
              selected={selected().includes(note().id)}
              onSelect={() => toggleSelected(note().id)}
              onChange={() => {
                refresh.update((value) => value + 1);
                void reloadDraft();
              }}
            />
          )}
        </Each>
      </View>
      <If when={more()}>
        <Button variant="outline" class="w-full" disabled={loading()} onPress={() => void loadMore()}>
          更早的片段
        </Button>
      </If>
    </View>
  );
}
