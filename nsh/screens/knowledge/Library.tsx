import { cleanup, effect, Scroll, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import * as api from "../../lib/api";
import { collectionTags, countTags, EMPTY_TAG_FILTER, matchesTags, normalizeTags, type TagFilterState } from "../../lib/knowledge-tags";
import { assertUnchanged, validateWorkspaceFields } from "../../lib/workspace-actions";
import { useKnowledgeStore } from "../../stores/knowledge-store";
import { useSettingsStore } from "../../stores/settings-store";
import { Button } from "../../ui/Button";
import { Disclosure, Switch } from "../../ui/Controls";
import { Input, Textarea } from "../../ui/Field";
import { Icon, type IconName } from "../../ui/Icon";
import { Dialog, EMPTY_STATE } from "../../ui/Overlay";
import { PAGE_SCROLLBAR } from "../../ui/Scrollbars";
import { toast } from "../../ui/Toast";
import { WorkspaceAssistant } from "../ai/WorkspaceAssistant";
import { TagFilter, TagInput } from "./Tags";

export type LibraryKind = "document" | "skill";
const describe = (error: unknown) => String((error as Error)?.message || error);
const CAPTION: Record<api.LibraryAsset["status"], string> = {
  ready: "可检索",
  error: "解析失败",
  needs_ocr: "需要 OCR",
  needs_transcription: "待转写",
  needs_distillation: "待提炼",
  archived_transcript: "历史素材（不参与检索）",
};
const TITLE_LIMIT = 120;
const PURPOSE_LIMIT = 2000;
const MEGABYTE = 1024 * 1024;
const MAX_DOCUMENT_MB = 30;
const MAX_AUDIO_MB = 250;
/** 原文阅读每页的字数（核心按此分页）。 */
const READER_PAGE = 6000;
const IMPORTED: api.LibraryAsset["status"][] = ["ready", "needs_transcription", "needs_distillation"];

function CollectionEditor(props: { collection: api.LibraryCollection; onClose: () => void; onDone: () => Promise<void> }) {
  const title = signal(props.collection.title);
  const purpose = signal(props.collection.purpose);
  const tags = signal(collectionTags(props.collection));
  const busy = signal(false);
  const error = signal("");
  const save = async () => {
    busy.set(true);
    try {
      await api.libraryPutCollection({ ...props.collection, title: title(), purpose: purpose(), tags: tags(), category: tags()[0] || "" });
      await props.onDone();
      props.onClose();
    } catch (cause) {
      error.set(describe(cause));
    } finally {
      busy.set(false);
    }
  };
  return (
    <Dialog
      open
      title="编辑资料集"
      description="标签和用途会提供给 AI，帮助它选择相关资料。"
      closeLabel="取消"
      onClose={() => !busy() && props.onClose()}
      footer={
        <>
          <Button variant="ghost" disabled={busy()} onPress={props.onClose}>
            取消
          </Button>
          <Button variant="primary" icon={busy() ? "loaderCircle" : undefined} disabled={busy() || !title().trim()} onPress={() => void save()}>
            保存设置
          </Button>
        </>
      }
    >
      <View class="gap-2">
        <Text class="text-sm text-app-text">名称</Text>
        <Input label="名称" value={title()} onChange={(value) => title.set(value.slice(0, TITLE_LIMIT))} />
      </View>
      <View class="gap-2">
        <Text class="text-sm text-app-text">标签</Text>
        <TagInput value={tags()} onChange={tags.set} />
        <Text class="text-[11px] text-app-text-muted">同一资料集可有多个标签，例如：前端、星河科技、面试。</Text>
      </View>
      <View class="gap-2">
        <Text class="text-sm text-app-text">用途</Text>
        <Textarea label="用途" class="min-h-24" value={purpose()} onChange={(value) => purpose.set(value.slice(0, PURPOSE_LIMIT))} />
      </View>
      <If when={error()}>
        <Text role="alert" class="text-sm text-app-status-danger">
          {error()}
        </Text>
      </If>
    </Dialog>
  );
}

interface Queued {
  key: string;
  file: api.LibraryPickedFile;
  status: "queued" | "importing" | "ready" | "error";
  error?: string;
}
const QUEUE_ICON: Record<Queued["status"], IconName> = { queued: "fileText", importing: "loaderCircle", ready: "circleCheck", error: "circleAlert" };

/** 批量导入：一次选中同一主题的多份文件；新建资料集时可顺带命名与打标签。 */
function BatchImport(props: { kind: LibraryKind; existing?: api.LibraryCollection; categories: string[]; onClose: () => void; onDone: (id: string) => Promise<void>; onCompile?: (id: string) => void }) {
  const { kind, existing } = props;
  const title = signal(existing?.title || "");
  const purpose = signal(existing?.purpose || "");
  const tags = signal<string[]>(existing ? collectionTags(existing) : []);
  const queue = signal<Queued[]>([]);
  const busy = signal(false);
  const error = signal("");
  const collectionId = signal(existing?.id || "");
  const detailsOpen = signal(false);
  const aiConfigured = () => Boolean(useSettingsStore().aiApiKey.trim() && useSettingsStore().aiBaseURL.trim());
  const autoWiki = signal(aiConfigured() && kind === "document");
  // 选过但没导入的文件由核心暂存着，离开时交还。
  const pickedTokens: string[] = [];
  cleanup(() => pickedTokens.length && void api.libraryReleasePicks(pickedTokens).catch(() => undefined));

  const choose = async () => {
    try {
      const picked = (await api.libraryChooseFiles(kind)) ?? [];
      pickedTokens.push(...picked.map((file) => file.token));
      if (!title().trim() && picked[0]) title.set(picked[0].name.replace(/\.[^.]+$/, "").slice(0, TITLE_LIMIT));
      const fresh = picked.filter((file) => !queue().some((old) => old.file.name === file.name && old.file.size === file.size && old.file.lastModified === file.lastModified));
      queue.update((current) => [...current, ...fresh.map((file) => ({ key: crypto.randomUUID(), file, status: "queued" as const }))]);
    } catch (cause) {
      error.set(describe(cause));
    }
  };
  const mark = (key: string, patch: Partial<Queued>) => queue.update((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  const run = async () => {
    busy.set(true);
    error.set("");
    try {
      const id = collectionId() || (await api.libraryPutCollection({ title: title(), purpose: purpose(), tags: tags(), category: tags()[0] || "", kind, enabled: true }));
      collectionId.set(id);
      let allSuccess = true;
      let canCompile = queue().some((item) => item.status === "ready" && !api.isAudioAsset(item.file.name));
      for (const item of queue().filter((row) => row.status !== "ready")) {
        mark(item.key, { status: "importing", error: undefined });
        try {
          if (item.file.size > (api.isAudioAsset(item.file.name) ? MAX_AUDIO_MB : MAX_DOCUMENT_MB) * MEGABYTE) throw new Error(`文档最大${MAX_DOCUMENT_MB} MB，录音最大${MAX_AUDIO_MB} MB`);
          const result = await api.libraryImportPickedFile(id, item.file.token);
          const imported = IMPORTED.includes(result.status);
          if (!imported) allSuccess = false;
          if (result.status === "ready") canCompile = true;
          mark(item.key, { status: imported ? "ready" : "error", error: result.error });
        } catch (cause) {
          allSuccess = false;
          mark(item.key, { status: "error", error: describe(cause) });
        }
      }
      await props.onDone(id);
      if (allSuccess && canCompile && autoWiki() && kind === "document") props.onCompile?.(id);
    } catch (cause) {
      error.set(describe(cause));
    } finally {
      busy.set(false);
    }
  };
  const complete = () => queue().length > 0 && queue().every((item) => item.status === "ready");
  const caption = (item: Queued) =>
    item.status === "queued"
      ? `${Math.ceil(item.file.size / 1024)} KB · 等待导入`
      : item.status === "importing"
        ? "正在解析与建立索引…"
        : item.status === "ready"
          ? api.isAudioAsset(item.file.name)
            ? "原件已保留，下一步转写与提炼"
            : "已导入，可检索完整原文"
          : (item.error ?? "");
  const applyAssistant = async (actions: api.WorkspaceAction[], base: unknown) => {
    const old = base as { title: string; purpose: string; tags: string[] };
    assertUnchanged({ title: old.title, purpose: old.purpose, tags: old.tags }, { title: title(), purpose: purpose(), tags: tags() });
    for (const action of actions) {
      validateWorkspaceFields(action);
      if (action.kind !== "collection") throw Error("不是资料集命名/归类建议");
      if (action.fields.title !== undefined) title.set(String(action.fields.title));
      if (action.fields.purpose !== undefined) purpose.set(String(action.fields.purpose));
      if (Array.isArray(action.fields.tags)) tags.set(normalizeTags(action.fields.tags as string[]));
      else if (action.fields.category !== undefined) tags.set(normalizeTags([String(action.fields.category)]));
    }
  };

  return (
    <Dialog
      open
      width={672}
      title={existing ? `添加到「${existing.title}」` : kind === "skill" ? "上传 Skill 技能" : "新建资料集 · 批量导入"}
      description={kind === "skill" ? "上传 SKILL.md 或含引用资料的 ZIP 包。独立存放，可随时停用。" : "同一主题的不同格式，一次选中、一起导入。无需反复上传。"}
      closeLabel="取消"
      footerClass="mt-2"
      onClose={() => !busy() && props.onClose()}
      footer={
        <View class="flex-1 flex-row items-center gap-2">
          <Text class="min-w-0 flex-1 text-xs text-app-text-muted">导入会保留原件，成功的文件不会重复导入。</Text>
          <Button variant="ghost" disabled={busy()} onPress={props.onClose}>
            {collectionId() ? "完成" : "取消"}
          </Button>
          <If when={!complete()}>
            <Button testID="library-import" variant="primary" icon={busy() ? "loaderCircle" : "archive"} disabled={busy() || queue().length === 0 || (!collectionId() && !title().trim())} onPress={() => void run()}>
              {busy() ? "正在导入" : queue().some((item) => item.status === "error") ? "重试未完成文件" : `导入${autoWiki() && kind === "document" ? "并整理" : ""} ${queue().length} 个文件`}
            </Button>
          </If>
        </View>
      }
    >
      <Scroll class="min-h-0 shrink">
        <View testID="library-import-form" class="gap-4 pr-1">
          <BaseButton
            testID="library-choose"
            disabled={busy()}
            onPress={() => void choose()}
            class="items-center gap-2 rounded-[10px] border border-dashed border-app-accent bg-app-accent-soft/30 px-4 py-6 disabled:opacity-50 focus:outline-2 focus:outline-offset-[3px] focus:outline-app-accent"
          >
            <Icon name="upload" size={24} color="app-text" />
            <Text class="text-sm font-medium text-app-text">点击选择多个文件</Text>
            <Text class="text-center text-xs text-app-text-muted">
              {`${kind === "skill" ? "SKILL.md / ZIP 技能包" : "PDF / DOCX / CSV / XLSX / MD / TXT · MP3 / M4A / WAV / MP4 / WEBM / OGG / FLAC"} · 文档最大${MAX_DOCUMENT_MB} MB，录音最大${MAX_AUDIO_MB} MB`}
            </Text>
          </BaseButton>
          <If when={!existing}>
            <View class="gap-3">
              <View class="w-1/2 pr-1.5">
                <Text class="text-sm text-app-text">资料集名称</Text>
                <Input testID="library-title" label="资料集名称" value={title()} disabled={!!collectionId()} placeholder={kind === "skill" ? "例如：行为面试教练" : "例如：星河科技面试"} onChange={(value) => title.set(value.slice(0, TITLE_LIMIT))} />
              </View>
              <Disclosure contentClass="mt-3 gap-1.5" title="标签与用途（可选，稍后也能补充）" open={detailsOpen()} onToggle={() => detailsOpen.update((value) => !value)}>
                <View>
                  <Text class="text-sm text-app-text">标签</Text>
                  <TagInput value={tags()} suggestions={props.categories} disabled={!!collectionId()} onChange={tags.set} />
                </View>
                <View>
                  <Text class="text-sm text-app-text">用途</Text>
                  <Textarea label="资料集用途" value={purpose()} disabled={!!collectionId()} placeholder="例如：用于准备前端二面，重点关注项目追问与团队协作" onChange={(value) => purpose.set(value.slice(0, PURPOSE_LIMIT))} />
                </View>
              </Disclosure>
            </View>
          </If>
          <If when={queue().length > 0}>
            <View class="gap-2">
              <Text class="text-xs text-app-text-muted">{`${queue().filter((item) => item.status === "ready").length} / ${queue().length} 个文件已就绪`}</Text>
              <Each of={queue()} key={(item) => item.key}>
                {(item) => (
                  <View class="flex-row items-start gap-2 rounded-lg border border-app-border p-3">
                    <Icon name={QUEUE_ICON[item().status]} size={16} color={item().status === "ready" ? "app-accent" : item().status === "error" ? "app-status-warning" : "app-text"} />
                    <View class="min-w-0 flex-1">
                      <Text class="text-sm text-app-text">{item().file.name}</Text>
                      <Text class="mt-1 text-xs text-app-text-muted">{caption(item())}</Text>
                    </View>
                    <If when={!busy() && item().status !== "ready"}>
                      <Button size="icon-xs" variant="ghost" icon="x" label={`移除 ${item().file.name}`} onPress={() => queue.update((rows) => rows.filter((row) => row.key !== item().key))} />
                    </If>
                  </View>
                )}
              </Each>
            </View>
          </If>
          <If when={!existing}>
            <WorkspaceAssistant
              scope="upload"
              title="描述资料的主题和用途"
              placeholder="例如：这些都是星河科技前端面经，打上公司、前端、面试等标签，重点支持二面准备…"
              context={() => ({ title: title(), purpose: purpose(), tags: tags(), availableTags: props.categories, files: queue().map((item) => ({ name: item.file.name, size: item.file.size })) })}
              onApply={applyAssistant}
            />
          </If>
          <If when={kind === "document" && aiConfigured()}>
            <View class="flex-row items-center justify-between gap-3 rounded-md bg-app-surface-muted/50 p-3">
              <View class="min-w-0 flex-1">
                <Text class="text-xs text-app-text">导入后生成 Wiki 更新建议</Text>
                <Text class="mt-1 text-[10px] text-app-text-muted">会用已配置的AI逐段阅读文档；录音需先完成转写与提炼。</Text>
              </View>
              <Switch label="导入后整理Wiki" checked={autoWiki()} disabled={busy()} onChange={autoWiki.set} />
            </View>
          </If>
          <If when={error()}>
            <Text role="alert" class="text-sm text-app-status-danger">
              {error()}
            </Text>
          </If>
        </View>
      </Scroll>
    </Dialog>
  );
}

/** 资料集：按主题收纳原始资料与 Skill，左侧列表、右侧文件与原文检索。 */
export function Library(props: {
  kind: LibraryKind;
  /** 递增即打开“新建资料集”对话框（页头按钮与 Wiki 的“添加来源”共用）。 */
  createRequest: number;
  task: string;
  onCollections: (hasAny: boolean) => void;
  onCompile: (label: string, collectionId: string) => void;
  onAudio: (asset: api.LibraryAsset) => void;
  onOpenWiki: () => void;
  /** 资料集数据的修订号：外部采纳提案、转写后递增以重新读取。 */
  revision: number;
}) {
  const collections = signal<api.LibraryCollection[]>([]);
  const selected = signal("");
  const tagFilter = signal<TagFilterState>({ ...EMPTY_TAG_FILTER });
  const filter = signal("");
  const fileData = signal<{ collectionId: string; files: api.LibraryAsset[] }>({ collectionId: "", files: [] });
  const loading = signal(true);
  const error = signal("");
  const batch = signal<{ kind: LibraryKind; collection?: api.LibraryCollection } | null>(null);
  const editing = signal<api.LibraryCollection | null>(null);
  const reader = signal<api.LibraryRead | null>(null);
  const reading = signal(false);
  const query = signal("");
  const hits = signal<api.LibraryHit[] | null>(null);
  const searching = signal(false);
  const searchError = signal("");

  const ofKind = () => collections().filter((item) => item.kind === props.kind);
  const current = () => collections().find((item) => item.id === selected());
  const files = () => (fileData().collectionId === selected() ? fileData().files : []);
  const refresh = async () => {
    try {
      collections.set(await api.libraryCollections());
      error.set("");
    } catch (cause) {
      error.set(describe(cause));
    } finally {
      loading.set(false);
    }
  };
  effect(() => {
    props.revision;
    void refresh();
  });
  effect(() => props.onCollections(ofKind().length > 0));
  // 切换类型时，上一类型的选择与筛选不再适用。
  let lastKind = props.kind;
  effect(() => {
    if (props.kind === lastKind) return;
    lastKind = props.kind;
    tagFilter.set({ ...EMPTY_TAG_FILTER });
    selected.set("");
    hits.set(null);
  });
  let lastCreate = props.createRequest;
  effect(() => {
    if (props.createRequest === lastCreate) return;
    lastCreate = props.createRequest;
    batch.set({ kind: props.kind });
  });
  effect(() => {
    const id = selected();
    collections();
    if (!id) return;
    api.libraryAssets(id).then(
      (value) => selected() === id && fileData.set({ collectionId: id, files: value }),
      (cause) => selected() === id && toast.error(describe(cause)),
    );
  });

  const openFile = async (id: string, offset = 0) => {
    reading.set(true);
    try {
      reader.set(await api.libraryReadAsset(id, offset));
    } catch (cause) {
      toast.error(describe(cause));
    } finally {
      reading.set(false);
    }
  };
  const runSearch = async () => {
    if (!query().trim()) return hits.set(null);
    searching.set(true);
    searchError.set("");
    try {
      hits.set(await api.librarySearch(query().trim(), undefined, undefined, props.kind, tagFilter()));
    } catch (cause) {
      searchError.set(describe(cause));
    } finally {
      searching.set(false);
    }
  };
  const visible = () =>
    ofKind().filter((item) => matchesTags(collectionTags(item), tagFilter()) && `${item.title} ${item.purpose} ${collectionTags(item).join(" ")}`.toLowerCase().includes(filter().toLowerCase()));
  const tagCounts = () => countTags(ofKind());
  const filtering = () => !!filter() || tagFilter().tags.length > 0 || tagFilter().untagged;
  const skill = () => props.kind === "skill";
  const select = (id: string) => {
    selected.set(id);
    hits.set(null);
  };
  const applyAssistant = async (actions: api.WorkspaceAction[], base: unknown) => {
    const before = (base as { collections: api.LibraryCollection[] }).collections;
    const latest = await api.libraryCollections();
    for (const action of actions) {
      validateWorkspaceFields(action);
      if (action.kind !== "collection") throw Error("不是资料集整理操作");
      if (!action.targetId) continue;
      const [old, now] = [before.find((c) => c.id === action.targetId), latest.find((c) => c.id === action.targetId)];
      if (!old || !now) throw Error("资料集不存在");
      assertUnchanged(old, now);
    }
    // 针对同一资料集的多条建议合并成一次写入。
    const grouped = new Map<string, api.WorkspaceAction>();
    actions.forEach((action, index) => {
      const key = action.targetId || `new:${index}`;
      grouped.set(key, { ...action, fields: { ...grouped.get(key)?.fields, ...action.fields } });
    });
    for (const action of grouped.values()) {
      if (action.fields.category !== undefined && !Array.isArray(action.fields.tags)) action.fields.tags = normalizeTags([String(action.fields.category)]) as never;
      const old = latest.find((c) => c.id === action.targetId);
      selected.set(await api.libraryPutCollection({ ...old, title: old?.title || "", purpose: old?.purpose || "", category: old?.category || "", kind: props.kind, enabled: old?.enabled ?? true, ...action.fields }));
    }
    await refresh();
  };
  const readerRange = () => (reader() ? `${reader()!.offset + 1}–${reader()!.offset + [...reader()!.content].length}` : "0–0");

  return (
    <>
      <If when={error()}>
        <View role="alert" class="flex-row items-center gap-3 bg-app-status-danger/10 px-5 py-3">
          <Text class="shrink text-sm text-app-status-danger">{error()}</Text>
          <Button variant="outline" size="sm" onPress={() => void refresh()}>
            重试
          </Button>
        </View>
      </If>
      <If when={ofKind().length > 0}>
        <View class="mb-3 shrink-0">
          <WorkspaceAssistant
            scope="library"
            title="与资料库对话"
            placeholder={current() ? `问「${current()!.title}」的资料、提炼准备重点，或描述该打哪些标签…` : "询问已有资料，或描述要建立什么主题、怎样打标签…"}
            examples={["根据这些资料，整理面试准备重点并给出来源", "帮我建立一个星河科技面试资料集，打上「前端」和「面试」标签"]}
            context={() => ({ collectionId: current()?.id, collections: ofKind() })}
            targetLabel={(action, base) => (base as { collections: api.LibraryCollection[] }).collections.find((c) => c.id === action.targetId)?.title || "新建资料集"}
            onSaveAnswer={async (answer) => {
              const path = await api.knowledgeSaveAnswer(answer);
              useKnowledgeStore.setState({ pendingOpen: { path, edit: false } });
              props.onOpenWiki();
            }}
            onApply={applyAssistant}
          />
        </View>
      </If>
      <If
        when={loading() || ofKind().length > 0}
        else={
          <View class={`${EMPTY_STATE} flex-1 rounded-[10px] bg-app-surface`}>
            <Icon name="folderOpen" size={32} color="app-accent" />
            <Text class="text-base font-semibold text-app-text">{skill() ? "添加 AI 可调用的技能" : "围绕一个主题，收好所有资料"}</Text>
            <Text class="max-w-md text-center text-xs leading-6 text-app-text-muted">
              {skill() ? "上传 SKILL.md 或 ZIP 技能包，与普通资料独立管理。" : "例如「星河科技面试」：一次加入面经 PDF、岗位 DOCX 和题目表格，无需按格式重复上传。"}
            </Text>
            <Button testID="library-create" variant="primary" size="sm" icon="plus" onPress={() => batch.set({ kind: props.kind })}>
              {skill() ? "上传 Skill" : "新建资料集"}
            </Button>
          </View>
        }
      >
        <View class="min-h-0 flex-1 flex-row overflow-hidden rounded-[10px] border border-app-border">
          <View class="w-[260px] shrink-0 border-r border-app-border bg-app-surface-muted">
            <View class="gap-2 border-b border-app-border p-3">
              <Input label="筛选资料集" placeholder="按名称或用途筛选…" value={filter()} onChange={filter.set} />
              <TagFilter
                value={tagFilter()}
                items={tagCounts()}
                total={ofKind().length}
                untaggedCount={ofKind().filter((c) => collectionTags(c).length === 0).length}
                onChange={(value) => {
                  tagFilter.set(value);
                  if (current() && !matchesTags(collectionTags(current()!), value)) selected.set("");
                  hits.set(null);
                }}
              />
              <Text class="pt-1 text-[10px] text-app-text-muted">{`资料集 · ${visible().length}${filter() ? " 个匹配" : ""}`}</Text>
            </View>
            <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 flex-1">
              <View class="gap-1 p-2">
                <If when={!loading()} else={<View class="p-5"><Text class="text-sm text-app-text">正在读取资料集…</Text></View>}>
                  <Each of={visible()} key={(item) => item.id}>
                    {(item) => (
                      <BaseButton
                        testID={`collection-${item().id}`}
                        selected={selected() === item().id}
                        onPress={() => select(item().id)}
                        class="items-stretch rounded-lg border border-transparent p-3 transition-colors hover:bg-app-hover selected:border-app-accent selected:bg-app-accent-soft focus:outline-2 focus:outline-offset-2 focus:outline-app-accent"
                      >
                        <View class="flex-row items-start justify-between gap-2">
                          <Text class="min-w-0 shrink text-[13px] font-semibold text-app-text">{item().title}</Text>
                          <Icon name="chevronRight" size={16} color="app-text" />
                        </View>
                        <Text class="mt-1 truncate text-[11px] leading-relaxed text-app-text-muted">{item().purpose || (item().kind === "skill" ? "可供 AI 调用的技能" : "按主题保存的原始资料")}</Text>
                        <Text class="mt-2 text-[10px] text-app-text">{`${item().assetCount} 个文件 · ${item().readyCount} 个可检索${item().enabled ? "" : " · 已停用"}`}</Text>
                        <If when={collectionTags(item()).length > 0}>
                          <Text class="mt-1 truncate text-[10px] text-app-text">{collectionTags(item()).map((tag) => `#${tag}`).join("  ")}</Text>
                        </If>
                      </BaseButton>
                    )}
                  </Each>
                  <If when={visible().length === 0}>
                    <View class="m-2 rounded-[10px] border border-dashed border-app-border p-6">
                      <Text class="text-sm leading-relaxed text-app-text-muted">
                        {filtering() ? "没有匹配的资料集" : skill() ? "上传 SKILL.md 或 ZIP 技能包。技能和普通资料独立存放，可随时启停。" : "例如新建「星河科技面试」，一次加入面经 PDF、岗位 DOCX 和题目表格。"}
                      </Text>
                    </View>
                  </If>
                </If>
              </View>
            </Scroll>
          </View>
          <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 min-w-0 flex-1 bg-app-bg">
            <View class="p-5">
              <If
                when={current()}
                else={
                  <View class="min-h-52 items-center justify-center">
                    <Icon name="folderOpen" size={40} color="app-text-muted" />
                    <Text class="mt-3 text-lg font-semibold text-app-text">选择一个资料集</Text>
                    <Text class="mt-2 max-w-md text-center text-sm leading-relaxed text-app-text-muted">从左侧查看已有资料，或新建主题批量导入文件。</Text>
                  </View>
                }
              >
                {(collection) => (
                  <>
                    <View class="flex-row flex-wrap items-start justify-between gap-3">
                      <View class="min-w-0 flex-1">
                        <View class="flex-row flex-wrap items-center gap-1.5">
                          <Text class="text-[11px] text-app-text-muted">资料集</Text>
                          <Each of={collectionTags(collection())}>
                            {(tag) => (
                              <BaseButton
                                onPress={() => {
                                  tagFilter.set({ tags: [tag()], match: "all", untagged: false });
                                  hits.set(null);
                                }}
                                class="max-w-48 rounded bg-app-surface-muted px-1.5 py-0.5 hover:bg-app-hover"
                              >
                                <Text class="truncate text-[11px] text-app-text-muted">{`#${tag()}`}</Text>
                              </BaseButton>
                            )}
                          </Each>
                        </View>
                        <Text class="mt-1 text-xl font-semibold text-app-text">{collection().title}</Text>
                      </View>
                      <View class="flex-row flex-wrap gap-2">
                        <Button variant="outline" size="sm" icon="pencil" onPress={() => editing.set(collection())}>
                          编辑资料集
                        </Button>
                        <If when={!skill()}>
                          <Button variant="outline" size="sm" icon="sparkles" disabled={!!props.task || collection().readyCount === 0} onPress={() => props.onCompile("正在编译 Wiki", collection().id)}>
                            整理 / 更新 Wiki
                          </Button>
                        </If>
                        <Button size="sm" icon="upload" onPress={() => batch.set({ kind: collection().kind, collection: collection() })}>
                          {`批量添加${skill() ? " Skill" : "资料"}`}
                        </Button>
                      </View>
                    </View>
                    <If when={collection().purpose}>
                      <View class="mt-4 rounded-lg bg-app-surface p-3"><Text class="text-xs leading-6 text-app-text-secondary">{collection().purpose}</Text></View>
                    </If>
                    <Text class="mt-3 text-[11px] text-app-text-muted">{`${files().length} 个文件    ${collection().readyCount} 个可检索    ${collection().kind === "skill" ? "Skill 技能" : "资料文档"}`}</Text>
                    <If when={skill()}>
                      <View class="mt-4 flex-row flex-wrap items-center gap-3">
                        <Switch
                          label="允许 AI 使用此 Skill"
                          checked={collection().enabled}
                          onChange={(enabled) => void api.libraryPutCollection({ ...collection(), enabled }).then(refresh, (cause) => toast.error(describe(cause)))}
                        />
                        <Text class="text-sm text-app-text">允许 AI 使用此 Skill</Text>
                        <Text class="text-xs text-app-text-muted">{collection().enabled ? "已启用，可检索和阅读" : "已停用，不提供给 AI"}</Text>
                      </View>
                    </If>
                    <View class="mt-6 flex-row items-center justify-between">
                      <View class="flex-row items-baseline gap-2">
                        <Text class="text-[13px] font-semibold text-app-text">文件</Text>
                        <Text class="text-sm text-app-text-muted">{String(files().length)}</Text>
                      </View>
                      <Text class="text-xs text-app-text-muted">保留原件 · 相同文件自动去重</Text>
                    </View>
                    <View class="mt-3 rounded-[10px] border border-app-border bg-app-surface">
                      <Each of={files()} key={(file) => file.id}>
                        {(file, index) => (
                          <View class={`flex-row flex-wrap items-center gap-3 px-4 py-3 ${index() > 0 ? "border-t border-app-border" : ""}`}>
                            <View class="w-11 shrink-0 items-center rounded-md bg-app-hover py-2">
                              <Text class="text-[10px] font-semibold text-app-text uppercase">{file().extension}</Text>
                            </View>
                            <View class="min-w-0 flex-1">
                              <Text class="text-sm font-medium text-app-text">{file().filename}</Text>
                              <Text class={`mt-1 text-xs ${file().status === "ready" ? "text-app-accent" : "text-app-status-warning"}`}>
                                {`${CAPTION[file().status]}${file().status === "ready" ? ` · ${file().characters.toLocaleString()} 字` : file().error ? ` · ${file().error}` : ""}`}
                              </Text>
                            </View>
                            <View class="flex-row gap-1">
                              <Button
                                size="sm"
                                variant="ghost"
                                icon="fileText"
                                disabled={(!api.isAudioAsset(file().filename) && file().status !== "ready") || reading()}
                                onPress={() => (api.isAudioAsset(file().filename) ? props.onAudio(file()) : void openFile(file().id))}
                              >
                                {api.isAudioAsset(file().filename) ? "转写 / 知识" : "查看原文"}
                              </Button>
                              <Button size="sm" variant="ghost" icon="externalLink" onPress={() => void api.libraryOpenOriginal(file().id).catch((cause) => toast.error(describe(cause)))}>
                                打开原件
                              </Button>
                            </View>
                          </View>
                        )}
                      </Each>
                      <If when={files().length === 0}>
                        <View class="p-8"><Text class="text-center text-sm text-app-text-muted">还没有文件，点击“批量添加资料”一次加入多份文件。</Text></View>
                      </If>
                    </View>
                  </>
                )}
              </If>
              <View class="mt-8 rounded-[10px] border border-app-border bg-app-surface-muted p-4">
                <View class="flex-row items-center gap-2">
                  <Icon name="search" size={16} color="app-text" />
                  <Text class="text-[13px] font-semibold text-app-text">搜索原文</Text>
                </View>
                <Text class="mt-1 text-xs leading-relaxed text-app-text-muted">
                  {`搜索当前类型的完整资料：${skill() ? "已启用的 Skill" : "资料文档"}${tagFilter().untagged ? " / 未打标签" : tagFilter().tags.length ? ` / ${tagFilter().match === "all" ? "同时包含" : "任一标签"}：${tagFilter().tags.join("、")}` : ""}。`}
                </Text>
                <View class="mt-3 flex-row gap-2">
                  <Input class="min-w-0 flex-1" label="检索知识原文" placeholder="输入公司、岗位或知识关键词…" value={query()} onChange={query.set} onSubmit={() => void runSearch()} />
                  <Button variant="outline" icon={searching() ? "loaderCircle" : "search"} disabled={searching()} onPress={() => void runSearch()}>
                    检索
                  </Button>
                </View>
                <If when={searchError()}>
                  <Text role="alert" class="mt-3 text-sm text-app-status-danger">
                    {searchError()}
                  </Text>
                </If>
                <If when={hits()}>
                  <View class="mt-4 gap-2">
                    <Each of={hits() ?? []}>
                      {(hit) => (
                        <BaseButton
                          accessibilityLabel={`${hit().collection} / ${hit().filename}：阅读来源原文`}
                          onPress={() => void openFile(hit().assetId, hit().offset)}
                          class="items-start rounded-lg border border-app-border bg-app-surface p-3 focus:outline-2 focus:outline-app-accent"
                        >
                          <Text class="text-xs font-semibold text-app-text">{`${hit().collection} / ${hit().filename}`}</Text>
                          <Text class="mt-2 line-clamp-4 text-xs leading-relaxed text-app-text-muted">{hit().excerpt}</Text>
                          <Text class="mt-2 text-xs text-app-accent">阅读来源原文 →</Text>
                        </BaseButton>
                      )}
                    </Each>
                    <If when={hits()?.length === 0}>
                      <Text class="text-sm text-app-text-muted">没有找到相关原文，请尝试其他关键词。</Text>
                    </If>
                  </View>
                </If>
              </View>
            </View>
          </Scroll>
        </View>
      </If>
      <If when={batch()}>
        {(request) => (
          <Each of={[`${request().kind}:${request().collection?.id ?? "new"}`]}>
            {() => (
              <BatchImport
                kind={request().kind}
                existing={request().collection}
                categories={tagCounts().map((tag) => tag.name)}
                onClose={() => batch.set(null)}
                onCompile={(id) => {
                  batch.set(null);
                  props.onCompile("正在整理新资料", id);
                }}
                onDone={async (id) => {
                  await refresh();
                  selected.set(id);
                }}
              />
            )}
          </Each>
        )}
      </If>
      <If when={editing()}>{(collection) => <Each of={[collection().id]}>{() => <CollectionEditor collection={collection()} onClose={() => editing.set(null)} onDone={refresh} />}</Each>}</If>
      <Dialog
        open={!!reader()}
        width={768}
        height={720}
        title={reader()?.filename ?? ""}
        description={`完整解析原文 · ${reader()?.total.toLocaleString() ?? 0} 字 · 当前 ${readerRange()}`}
        closeLabel="关闭"
        onClose={() => reader.set(null)}
        footer={
          <>
            <Button variant="outline" disabled={!reader() || reader()!.offset === 0 || reading()} onPress={() => reader() && void openFile(reader()!.assetId, Math.max(0, reader()!.offset - READER_PAGE))}>
              上一页
            </Button>
            <Button icon={reading() ? "loaderCircle" : undefined} disabled={reader()?.nextOffset == null || reading()} onPress={() => reader()?.nextOffset != null && void openFile(reader()!.assetId, reader()!.nextOffset!)}>
              下一页
            </Button>
          </>
        }
      >
        <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 flex-1 rounded-[10px] border border-app-border bg-app-surface-muted">
          <View class="p-4"><Text class="text-sm leading-relaxed text-app-text">{reader()?.content ?? ""}</Text></View>
        </Scroll>
      </Dialog>
    </>
  );
}
