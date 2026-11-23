import { cleanup, Scroll, signal, Text, View, windowSize } from "nsh";
import * as api from "../../lib/api";
import { stripFrontmatter } from "../../lib/knowledge-page";
import { useSettingsStore } from "../../stores/settings-store";
import { Button } from "../../ui/Button";
import { Disclosure, Switch } from "../../ui/Controls";
import { Textarea } from "../../ui/Field";
import { Icon } from "../../ui/Icon";
import { Dialog } from "../../ui/Overlay";
import { toast } from "../../ui/Toast";

type Result = Awaited<ReturnType<typeof api.knowledgeApplyDraft>>;
const NOTES = { conflicts: "冲突与不确定性", insights: "整理发现", questions: "值得继续追问" } as const;

function PageChange(props: { page: api.WikiPlannedPage }) {
  const open = signal(false);
  const beforeOpen = signal(false);
  return (
    <View testID="wiki-page-change" class="rounded-lg border border-app-border bg-app-surface">
      <View role="button" accessibilityLabel={props.page.title} onPress={() => open.update((value) => !value)} class="flex-row items-center gap-2 p-3">
        <Icon name={open() ? "chevronDown" : "chevronRight"} size={12} color="app-text" />
        <Icon name="fileText" size={16} color="app-text" />
        <Text class="min-w-0 flex-1 truncate text-xs font-medium text-app-text">{props.page.title}</Text>
        <Text class="text-[10px] text-app-text-muted">{props.page.before ? "更新" : "新建"}</Text>
      </View>
      <If when={open()}>
        <View class="gap-3 border-t border-app-border p-3">
          <If when={props.page.before}>
            <Disclosure titleClass="text-[11px]" contentClass="mt-2" title="查看修改前内容" open={beforeOpen()} onToggle={() => beforeOpen.update((value) => !value)}>
              <Text class="text-xs leading-6 text-app-text">{stripFrontmatter(props.page.before ?? "")}</Text>
            </Disclosure>
          </If>
          <Text class="text-xs leading-6 text-app-text">{props.page.body}</Text>
          <Text class="text-[10px] text-app-text-muted">{props.page.path}</Text>
        </View>
      </If>
    </View>
  );
}

/** 知识更新提案：提炼内容可校对后沉淀；Wiki 更新逐页审阅后一起采纳。每份提案新建一个实例。 */
export function KnowledgeDraftDialog(props: { draft: api.KnowledgeDraft; onClose: () => void; onApplied: (result: Result) => void; onNext?: (draft: api.KnowledgeDraft) => void }) {
  const draft = props.draft;
  const distill = draft.kind === "distill";
  const original = draft.payload.markdown || "";
  const text = signal(original);
  const busy = signal(false);
  const error = signal("");
  const saved = signal<Result | null>(null);
  const compile = signal(true);
  const evidenceOpen = signal(false);
  const structuralOpen = signal(false);
  let alive = true;
  cleanup(() => (alive = false));
  const configured = () => Boolean(useSettingsStore().aiApiKey.trim() && useSettingsStore().aiBaseURL.trim());
  const locked = () => busy() && !saved();

  const guarded = async (work: () => Promise<void>) => {
    busy.set(true);
    try {
      await work();
    } catch (cause) {
      error.set((cause as Error)?.message || String(cause));
    } finally {
      busy.set(false);
    }
  };
  const close = () => {
    if (locked()) return;
    // 改过但未沉淀的提炼稿随关闭保存，回来还能继续。
    if (distill && !saved() && text() !== original) void guarded(async () => (await api.knowledgeUpdateDraft(draft.id, text()), props.onClose()));
    else props.onClose();
  };
  const apply = () =>
    guarded(async () => {
      error.set("");
      const result = await api.knowledgeApplyDraft(draft.id, distill ? text() : undefined);
      saved.set(result);
      props.onApplied(result);
      toast.success(distill ? "提炼内容已沉淀，原件与转写稿保留" : "Wiki更新已保存");
      if (!compile() || !distill || !result.collectionId || !props.onNext) return;
      try {
        const next = await api.knowledgeCompilePrepare(result.collectionId);
        if (alive) props.onNext(next);
        else toast.success("Wiki更新建议已保存在知识库「待采纳」中");
      } catch (cause) {
        const message = `提炼内容已保存；Wiki整理未完成：${(cause as Error)?.message || String(cause)}。可稍后从资料集继续整理。`;
        if (alive) error.set(message);
        else toast.error(message);
      }
    });
  const coverage = draft.payload.coverage;

  return (
    <Dialog
      open
      flush
      width={896}
      maxHeight={windowSize().height * 0.9}
      headerClass="p-5 pr-12"
      title={draft.payload.title || "知识更新建议"}
      description={distill ? "校对提炼内容，再沉淀为可检索知识。完整转写不会默认进入知识索引。" : "原件保持不变；确认后一起更新页面、索引和双链。来源或页面变化时会阻止覆盖。"}
      closeLabel="稍后处理"
      onClose={close}
    >
      <Scroll class="min-h-0 shrink">
        <View testID="knowledge-draft" class="gap-4 p-5">
          <If when={coverage}>
            <Text class="text-xs text-app-text-muted">
              {`本次已处理 ${coverage?.files ?? coverage?.pages ?? 1} ${coverage?.pages ? "个页面" : "个文件"}${coverage?.chunks ? ` · ${coverage.chunks} 个全文分段` : ""}`}
            </Text>
          </If>
          <If when={coverage?.skipped?.length}>
            <View class="rounded-md bg-app-surface-muted p-3">
              <Text class="text-xs leading-6 text-app-text">
                {`${coverage?.skipped?.length} 份素材暂未编译：${(coverage?.skipped ?? []).map((s) => s.filename).join("、")}。请先转写/提炼或完成 OCR。`}
              </Text>
            </View>
          </If>
          <If
            when={distill}
            else={
              <View class="gap-2">
                <Each of={draft.payload.pages ?? []} key={(page) => page.path}>
                  {(page) => <PageChange page={page()} />}
                </Each>
                <If when={!draft.payload.pages?.length}>
                  <View class="rounded-md bg-app-surface-muted p-4"><Text class="text-xs text-app-text">本次没有需要改写的页面。可以查看维护发现和建议补充的问题。</Text></View>
                </If>
              </View>
            }
          >
            <View class="gap-2">
              <Text class="text-xs font-medium text-app-text">提炼内容 · 可修改</Text>
              <Textarea label="AI提炼内容" class="min-h-[360px] leading-6" value={text()} disabled={busy() || !!saved()} onChange={text.set} />
            </View>
            <If when={draft.payload.evidence?.length}>
              <Disclosure class="rounded-md border border-app-border p-3" tone="app-text" titleClass="font-medium" contentClass="mt-3 gap-2" title={`核对来源证据 · ${draft.payload.evidence?.length}`} open={evidenceOpen()} onToggle={() => evidenceOpen.update((value) => !value)}>
                <Each of={draft.payload.evidence ?? []}>{(item) => <View class="border-l-2 border-app-border pl-3"><Text class="text-xs leading-6 text-app-text-muted">{item().quote}</Text></View>}</Each>
              </Disclosure>
            </If>
            <If when={configured() && props.onNext}>
              <View class="flex-row items-center justify-between gap-3 rounded-md bg-app-surface-muted/50 p-3">
                <View class="min-w-0 flex-1">
                  <Text class="text-xs text-app-text">沉淀后继续生成 Wiki 更新建议</Text>
                  <Text class="mt-1 text-[11px] text-app-text-muted">归入已有公司、岗位与概念页，不停留在孤立摘要。</Text>
                </View>
                <Switch label="沉淀后整理Wiki" checked={compile()} disabled={busy() || !!saved()} onChange={compile.set} />
              </View>
            </If>
          </If>
          <Each of={["conflicts", "insights", "questions"] as const}>
            {(key) => (
              <If when={draft.payload[key()]?.length}>
                <View class="gap-1 rounded-md bg-app-surface-muted/50 p-3">
                  <Text class="mb-1 text-xs font-semibold text-app-text">{NOTES[key()]}</Text>
                  <Each of={draft.payload[key()] ?? []}>{(line) => <Text class="text-xs leading-6 text-app-text">{`• ${line()}`}</Text>}</Each>
                </View>
              </If>
            )}
          </Each>
          <If when={draft.payload.structural?.issues?.length}>
            <Disclosure tone="app-text" contentClass="mt-2 gap-1" title={`结构检查 · ${draft.payload.structural?.issues?.length}`} open={structuralOpen()} onToggle={() => structuralOpen.update((value) => !value)}>
              <Each of={draft.payload.structural?.issues ?? []}>{(line) => <Text class="text-xs leading-6 text-app-text-muted">{`• ${line()}`}</Text>}</Each>
            </Disclosure>
          </If>
          <If when={error()}>
            <Text role="alert" class="text-xs leading-6 text-destructive">
              {error()}
            </Text>
          </If>
        </View>
      </Scroll>
      <View class="shrink-0 flex-row flex-wrap items-center gap-2 border-t border-app-border p-4">
        <Text class="min-w-0 flex-1 text-[10px] text-app-text-muted">{busy() ? "正在处理，完成结果会保留" : saved() ? "已保存；可在资料集与Wiki继续查看" : "提案已保存在本机，稍后仍可回来处理"}</Text>
        <If when={!saved()}>
          <Button size="sm" variant="ghost" disabled={busy()} onPress={() => void guarded(async () => (await api.knowledgeDiscardDraft(draft.id), props.onClose()))}>
            放弃提案
          </Button>
        </If>
        <Button size="sm" variant="outline" disabled={locked()} onPress={close}>
          {saved() ? (busy() ? "后台继续，先关闭" : "完成") : "稍后处理"}
        </Button>
        <If when={!saved()}>
          <Button testID="draft-apply" size="sm" variant="primary" icon={busy() ? "loaderCircle" : "check"} disabled={busy() || (distill ? !text().trim() : !draft.payload.pages?.length)} onPress={() => void apply()}>
            {busy() ? "处理中" : distill ? "沉淀为知识" : "采纳这批更新"}
          </Button>
        </If>
        <If when={saved()?.pages.length}>
          <Button variant="ghost" size="sm" icon="externalLink" onPress={() => void api.knowledgeOpenVault()}>
            打开 Wiki 文件夹
          </Button>
        </If>
      </View>
    </Dialog>
  );
}
