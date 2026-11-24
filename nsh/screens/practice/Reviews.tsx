import { cleanup, Scroll, signal, Text, View } from "nsh";
import * as api from "../../lib/api";
import { navigate } from "../../lib/router";
import { useEditorStore } from "../../stores/editor-store";
import type { PracticeReview } from "../../types/practice";
import { Button } from "../../ui/Button";
import { Select, Textarea } from "../../ui/Field";
import { PageDescription, PageTitle } from "../../ui/Page";
import { PAGE_SCROLLBAR } from "../../ui/Scrollbars";
import { toast } from "../../ui/Toast";

export const FINDING_KIND = { knowledge: "补知识", expression: "练表达", fact: "补事实" };

/** 一条待复习项：回答依据、准备动作与自己的复习笔记。 */
export function PracticeReviewRow(props: { item: PracticeReview; onSaved: () => Promise<void>; onPractice: () => void }) {
  const note = signal(props.item.note);
  const saving = signal(false);
  const save = async (status: "open" | "mastered") => {
    if (saving()) return;
    saving.set(true);
    try {
      await api.practiceReviewUpdate(props.item.sessionId, props.item.index, status, note());
      await props.onSaved();
      toast.success("复习记录已保存");
    } catch (error) {
      toast.error(String((error as Error)?.message || error));
    } finally {
      saving.set(false);
    }
  };
  const item = () => props.item;
  return (
    <View class="gap-2 rounded-lg border border-app-border p-3">
      <View class="flex-row flex-wrap gap-2">
        <Text class="shrink text-xs leading-6 font-bold text-app-text">{`${FINDING_KIND[item().finding.kind]} · ${item().finding.detail}`}</Text>
        <Text class="text-xs leading-6 text-app-text-muted">{item().status === "mastered" ? "已掌握" : "待复习"}</Text>
      </View>
      <Text class="text-xs leading-6 text-app-text">{`来源：${item().target?.label || "综合面试"} · 版本 ${item().resumeVersionId}`}</Text>
      <View class="border-l-2 border-app-border pl-2"><Text class="text-xs leading-6 text-app-text-muted">{`回答依据：${item().finding.quote}`}</Text></View>
      <Text class="text-xs leading-6 text-app-text">{`准备动作：${item().finding.nextAction}`}</Text>
      <Text class="text-xs text-app-text">我的复习笔记</Text>
      <Textarea label="我的复习笔记" value={note()} disabled={saving()} onChange={note.set} />
      <View class="flex-row flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={saving()} onPress={() => void save(item().status)}>
          保存笔记
        </Button>
        <Button size="sm" variant="outline" disabled={saving()} onPress={() => void save(item().status === "mastered" ? "open" : "mastered")}>
          {item().status === "mastered" ? "重新复习" : "标记已掌握"}
        </Button>
        <Button size="sm" variant="ghost" disabled={saving()} onPress={props.onPractice}>
          围绕这条再练
        </Button>
      </View>
    </View>
  );
}

const STATUS_FILTERS = { open: "待复习", mastered: "已掌握", all: "全部" } as const;
const ALL_KINDS = "all";

/** 待复习清单：把面试里的知识、表达与事实缺口变成下一次准备。 */
export function PracticeReviewBoard() {
  const items = signal<PracticeReview[]>([]);
  const loading = signal(true);
  const error = signal("");
  const status = signal<keyof typeof STATUS_FILTERS>("open");
  const kind = signal(ALL_KINDS);
  let generation = 0;
  const refresh = async () => {
    const request = ++generation;
    try {
      const values = await api.practiceReviewList();
      if (request !== generation) return;
      items.set(values);
      error.set("");
    } catch (cause) {
      if (request === generation) error.set(String((cause as Error)?.message || cause));
    } finally {
      if (request === generation) loading.set(false);
    }
  };
  void refresh();
  cleanup(() => generation++);
  const practice = async (item: PracticeReview) => {
    try {
      const session = (await api.practiceList()).find((s) => s.id === item.sessionId);
      if (!session) throw Error("练习来源不存在");
      if (!(await api.getResume(session.resumeId))) throw Error("原简历已删除，复习笔记和回答依据仍保留；请先选择一份现有简历再练习");
      useEditorStore.getState().setToolPrefill({ ...session.context, applicationId: session.applicationId || undefined, practiceTarget: session.target || undefined });
      useEditorStore.getState().setPendingModal("interview");
      navigate({ name: "editor", id: session.resumeId });
    } catch (cause) {
      toast.error(String((cause as Error)?.message || cause));
    }
  };
  const visible = () => items().filter((item) => (status() === "all" || item.status === status()) && (kind() === ALL_KINDS || item.finding.kind === kind()));
  return (
    <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 flex-1">
      <View accessibilityLabel="面试复习清单" class="gap-4">
        <View>
          <PageTitle>待复习</PageTitle>
          <PageDescription>把面试中的知识、表达和事实缺口变成下一次准备；每项保留回答依据与简历版本。</PageDescription>
        </View>
        <View class="flex-row flex-wrap items-center gap-2">
          <Each of={Object.keys(STATUS_FILTERS) as (keyof typeof STATUS_FILTERS)[]}>
            {(value) => (
              <Button size="sm" variant={status() === value() ? "selected" : "outline"} onPress={() => status.set(value())}>
                {STATUS_FILTERS[value()]}
              </Button>
            )}
          </Each>
          <Select label="复习来源类型" value={kind()} options={[{ value: ALL_KINDS, label: "全部类型" }, ...Object.entries(FINDING_KIND).map(([value, label]) => ({ value, label }))]} onChange={kind.set} />
        </View>
        <If when={loading()}>
          <Text class="text-xs text-app-text-muted">正在读取本机复习记录…</Text>
        </If>
        <If when={!loading() && error()}>
          <View role="alert" class="flex-row items-center gap-2">
            <Text class="text-xs text-destructive">{error()}</Text>
            <Button variant="ghost" size="xs" onPress={() => void refresh()}>
              重试
            </Button>
          </View>
        </If>
        <If when={!loading() && !error()}>
          <Each of={visible()} key={(item) => `${item.sessionId}:${item.index}:${item.status}`}>
            {(item) => <PracticeReviewRow item={item()} onSaved={refresh} onPractice={() => void practice(item())} />}
          </Each>
          <If when={visible().length === 0}>
            <View class="rounded-lg border border-dashed border-app-border p-6"><Text class="text-sm text-app-text-muted">完成一次经历练习并生成复盘后，有回答依据的待补内容会出现在这里。</Text></View>
          </If>
        </If>
      </View>
    </Scroll>
  );
}
