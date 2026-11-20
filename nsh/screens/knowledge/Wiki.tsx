import { computed, effect, type JSX, keymap, openUrl, PanResponder, Scroll, type ScrollRef, signal, Text, View } from "nsh";
import { Button as BaseButton, Input as BaseInput, TextView } from "nsh/base";
import { t } from "nsh/i18n";
import * as api from "../../lib/api";
import { mergeKnowledgeGraph } from "../../lib/knowledge-graph";
import { parsePurpose, PURPOSE_HEADINGS, type PurposeFields, serializePurpose, stripFrontmatter, WIKILINK_SCHEME, wikilinksToMarkdown } from "../../lib/knowledge-page";
import { navigate } from "../../lib/router";
import { formatWikiTimestamp, reorderWikiTabs, resolveWikiFile, resolveWikiTarget, wikiBreadcrumb, wikiExtraProperties, wikiHeadings } from "../../lib/wiki-workspace";
import { NO_PROPOSALS, useJournalStore } from "../../stores/journal-store";
import { type PendingEntity, useKnowledgeStore } from "../../stores/knowledge-store";
import { useSettingsStore } from "../../stores/settings-store";
import { useUIStore } from "../../stores/ui-store";
import { useWikiWorkspace } from "../../stores/wiki-workspace-store";
import type { Resume } from "../../types/resume";
import { Button } from "../../ui/Button";
import { Textarea } from "../../ui/Field";
import { Icon, type IconName } from "../../ui/Icon";
import { Dialog, Menu } from "../../ui/Overlay";
import { Sortable } from "../../ui/Sortable";
import { toast } from "../../ui/Toast";
import { KnowledgeProposalCard } from "../ai/ProposalCards";
import { WorkspaceAssistant } from "../ai/WorkspaceAssistant";
import { KnowledgeGraph } from "../insights/KnowledgeGraph";
import { KnowledgeDraftDialog } from "./DraftDialog";
import { type WikiConflict, WikiConflictDialog, WikiCreateDialog, WikiPropertiesDialog } from "./WikiDialogs";
import { type ExplorerMode, WikiExplorer } from "./WikiExplorer";

const GRAPH = "@graph";
const GRAPH_TITLE = "知识图谱";
const MIN_NAV_WIDTH = 205;
const MAX_NAV_WIDTH = 360;
const SIDE_WIDTH = 300;
const SEARCH_DELAY_MS = 220;
const SEARCH_LIMIT = 40;
const MENTION_LIMIT = 30;
const QUICK_LIMIT = 30;
const tk = (key: string, values?: Record<string, unknown>) => t(`knowledge.${key}`, values);
const errorMessage = (cause: unknown) => String((cause as Error)?.message || cause);
const fail = (cause: unknown) => void toast.error(errorMessage(cause));
const TYPE_NAMES: Record<string, string> = {
  root: "工作区说明",
  company: "公司",
  role: "岗位",
  concept: "概念",
  experience: "经验",
  guide: "准备指南",
  question: "综合问答",
  source: "来源",
  skill: "岗位画像",
  sop: "工作流程",
  market: "市场",
  note: "笔记",
};
const PROPERTY_NAMES: Record<string, string> = { created: "创建于", author: "作者", published: "发布日期", description: "描述", source: "来源链接" };
const SIDE_TABS: { id: "outline" | "backlinks" | "ai"; label: string; icon: IconName }[] = [
  { id: "outline", label: "大纲", icon: "list" },
  { id: "backlinks", label: "链接", icon: "link2" },
  { id: "ai", label: "AI", icon: "sparkles" },
];

/** 按一至三级标题把正文切成段（与大纲的识别规则一致），每段单独渲染，大纲才能滚到对应位置。 */
function splitByHeadings(markdown: string) {
  const sections: { heading: boolean; text: string }[] = [];
  let fenced = false;
  let current: string[] = [];
  let heading = false;
  const flush = () => (current.length || heading) && sections.push({ heading, text: current.join("\n") });
  for (const line of markdown.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    else if (!fenced && /^#{1,3}\s+.+$/.test(line)) {
      flush();
      current = [];
      heading = true;
    }
    current.push(line);
  }
  flush();
  return sections;
}

function PanelHeading(props: { children: string; count?: number }) {
  return (
    <View class="mb-2.5 flex-row items-center justify-between">
      <Text class="text-[11px] font-semibold text-app-text">{props.children}</Text>
      {props.count === undefined ? null : <Text class="text-[10px] text-app-text-muted">{String(props.count)}</Text>}
    </View>
  );
}

function RelatedRow(props: { icon: IconName; children: string; onPress: () => void }) {
  return (
    <BaseButton onPress={props.onPress} class="flex-row items-center gap-[7px] rounded-[5px] px-[7px] py-1.5 hover:bg-app-hover focus:outline-2 focus:outline-app-accent">
      <Icon name={props.icon} size={12} color="app-text-muted" />
      <Text class="min-w-0 shrink truncate text-[11px] text-app-text-muted">{props.children}</Text>
    </BaseButton>
  );
}

function PropertyRow(props: { label: string; icon?: IconName; children: JSX.Element }) {
  return (
    <View class="flex-row gap-2.5">
      <View class="w-[102px] shrink-0 flex-row items-center gap-[7px]">
        {props.icon ? <Icon name={props.icon} size={12} color="app-text-muted" /> : null}
        <Text class="text-[11px] text-app-text-muted">{props.label}</Text>
      </View>
      <View class="min-w-0 flex-1">{props.children}</View>
    </View>
  );
}

/** 求职 Wiki：目录、标签页、笔记正文与可开关的辅助栏。笔记是本机的 Markdown 文件。 */
export function Wiki(props: { onAddSource?: () => void; onChange?: () => void }) {
  const knowledge = () => useKnowledgeStore();
  const store = useKnowledgeStore.getState();
  const workspace = () => useWikiWorkspace();
  const conflict = signal<WikiConflict | null>(null);
  const folders = signal<string[]>([]);
  const folder = signal("wiki/guides");
  const explorerMode = signal<ExplorerMode>("files");
  const query = signal("");
  const hits = signal<api.KnowledgeSearchHit[]>([]);
  const searching = signal(false);
  const resultQuery = signal("");
  const quick = signal(false);
  const quickQuery = signal("");
  const quickIndex = signal(0);
  const create = signal<"note" | "folder" | null>(null);
  const properties = signal(false);
  const savingPath = signal<string | null>(null);
  const knowledgeDraft = signal<api.KnowledgeDraft | null>(null);
  const maintaining = signal(false);
  const lintIssues = signal<string[] | null>(null);
  const graph = signal<api.KnowledgeGraphData>({ nodes: [], edges: [] });
  const mentions = signal<api.KnowledgeSearchHit[]>([]);
  const resumes = signal<Resume[]>([]);
  const positions = new Map<string, number>();
  const sectionTops = new Map<number, number>();
  let scroll: ScrollRef | undefined;

  const pages = () => knowledge().pages;
  const active = () => workspace().active;
  const graphActive = () => active() === GRAPH;
  const selected = () => pages().find((page) => page.path === active());
  const ready = () => active() === knowledge().selectedPath;
  const editing = () => !!active() && workspace().editingPaths.includes(active()!);
  const currentDraft = () => (active() ? knowledge().drafts[active()!] : undefined);
  const draftContent = () => {
    const draft = currentDraft();
    return typeof draft === "object" ? serializePurpose(draft) : (draft ?? knowledge().selectedContent);
  };
  const purpose = (): PurposeFields => {
    const draft = currentDraft();
    return typeof draft === "object" ? draft : parsePurpose(draftContent());
  };
  const dirty = () => currentDraft() !== undefined && draftContent() !== knowledge().selectedContent;
  const configured = () => !!(useSettingsStore().aiApiKey.trim() && useSettingsStore().aiBaseURL.trim());
  const proposals = () => useJournalStore().knowledgeProposals.__global__ ?? NO_PROPOSALS;
  const titleOf = (path: string) => (path === GRAPH ? GRAPH_TITLE : pages().find((page) => page.path === path)?.title || path.split("/").pop() || path);

  const refreshGraph = () => api.knowledgeGraph().then(graph.set, fail);
  const refreshFolders = () => api.knowledgeFolders().then(folders.set, fail);
  const openPage = async (path: string) => {
    if (useWikiWorkspace.getState().active !== path) useWikiWorkspace.getState().open(path);
    if (path !== GRAPH) await store.select(path).catch(fail);
  };
  const setEditing = (value: boolean) => {
    const state = useWikiWorkspace.getState();
    if (!state.active || state.active === GRAPH) return;
    useWikiWorkspace.setState({ editingPaths: value ? [...new Set([...state.editingPaths, state.active])] : state.editingPaths.filter((path) => path !== state.active) });
  };

  // 进入时恢复上次打开的标签页；别处要求打开的页面优先。
  const pending = store.pendingOpen;
  store
    .load()
    .then(async () => {
      const known = useKnowledgeStore.getState().pages;
      const state = useWikiWorkspace.getState();
      const valid = (path: string) => path === GRAPH || known.some((page) => page.path === path);
      useWikiWorkspace.setState({ tabs: state.tabs.filter(valid), initialized: true });
      const target =
        !pending && state.initialized && state.active === null ? null : pending && valid(pending.path) ? pending.path : state.active && valid(state.active) ? state.active : useKnowledgeStore.getState().selectedPath;
      if (target && valid(target)) {
        await openPage(target);
        if (pending?.edit) setEditing(true);
      } else useWikiWorkspace.setState({ active: null });
      useKnowledgeStore.setState({ pendingOpen: null });
    })
    .catch(fail);
  void refreshFolders();
  void refreshGraph();
  void useJournalStore.getState().hydrate();
  api.listResumes().then((items) => resumes.set(items as Resume[]), fail);

  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let searchRequest = 0;
  effect(() => {
    const text = query().trim();
    const fullText = explorerMode() === "search" && !!text && !text.startsWith("#");
    const request = ++searchRequest;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      if (!fullText) {
        hits.set([]);
        resultQuery.set(text);
        return searching.set(false);
      }
      searching.set(true);
      api
        .knowledgeSearch(text, undefined, SEARCH_LIMIT, false)
        .then((rows) => request === searchRequest && hits.set(rows), (cause) => request === searchRequest && fail(cause))
        .finally(() => {
          if (request !== searchRequest) return;
          resultQuery.set(text);
          searching.set(false);
        });
    }, SEARCH_DELAY_MS);
  });

  const neighbours = (from: "source" | "target", to: "source" | "target") => [...new Set(graph().edges.filter((edge) => edge[from] === active() && edge[to] !== active()).map((edge) => edge[to]))];
  const inbound = computed(() => neighbours("target", "source"));
  const outgoing = computed(() => neighbours("source", "target"));
  effect(() => {
    const title = selected()?.title;
    const path = active();
    if (workspace().sidePanel !== "backlinks" || !title) return;
    const linked = inbound();
    api.knowledgeSearch(title, undefined, MENTION_LIMIT, false).then(
      (rows) => active() === path && mentions.set(rows.filter((row) => row.path !== path && !linked.includes(row.path))),
      () => active() === path && mentions.set([]),
    );
  });

  const body = computed(() => {
    let text = stripFrontmatter(knowledge().selectedContent);
    // 正文开头重复的标题由页面标题承担，不再显示一次。
    const heading = text.match(/^\s*# ([^\n]+)\n/);
    if (heading && heading[1].trim() === selected()?.title) text = text.slice(heading[0].length);
    return text;
  });
  const sections = computed(() => splitByHeadings(wikilinksToMarkdown(body())));
  const outline = computed(() => wikiHeadings(body()));
  effect(() => {
    const path = active();
    knowledge().selectedContent;
    requestAnimationFrame(() => scroll?.scrollTo({ y: positions.get(path || "") || 0 }));
  });

  const changed = () => props.onChange?.();
  const save = async () => {
    const path = useWikiWorkspace.getState().active;
    const state = useKnowledgeStore.getState();
    if (!path || path === GRAPH || savingPath() || state.selectedPath !== path) return;
    const draft = state.drafts[path];
    const text = typeof draft === "object" ? serializePurpose(draft) : (draft ?? state.selectedContent);
    savingPath.set(path);
    try {
      await store.write(path, text);
      store.clearSavedDraft(path, draft);
      if (useWikiWorkspace.getState().active === path && useKnowledgeStore.getState().drafts[path] === undefined) setEditing(false);
      toast.success(tk("saved"));
      void refreshGraph();
      changed();
    } catch (cause) {
      // 磁盘上的文件被别处改过：不覆盖，交给用户比较后决定。
      if (!errorMessage(cause).includes("其他编辑器")) return fail(cause);
      await api.knowledgeRead(path).then((onDisk) => conflict.set({ path, text, onDisk, draft }), fail);
    } finally {
      savingPath.set(null);
    }
  };
  const closeTab = (path: string) => {
    const next = useWikiWorkspace.getState().close(path);
    if (next && next !== GRAPH) void store.select(next).catch(fail);
    if (useKnowledgeStore.getState().drafts[path] !== undefined) toast.info("标签页已关闭，未保存草稿仍保留在本机。");
  };
  const travel = (offset: number) => {
    const target = useWikiWorkspace.getState().travel(offset);
    if (target && target !== GRAPH) void store.select(target).catch(fail);
  };
  const overlayOpen = () => quick() || !!create() || properties() || !!conflict();
  const cycleTab = (step: number) => {
    const tabs = useWikiWorkspace.getState().tabs;
    if (tabs.length) void openPage(tabs[(tabs.indexOf(active() || "") + step + tabs.length) % tabs.length]);
  };
  const shortcut = (action: () => void) => () => !overlayOpen() && action();
  keymap.bind({
    "mod+o": shortcut(() => quick.set(true)),
    "mod+s": shortcut(() => void save()),
    "mod+e": shortcut(() => !graphActive() && setEditing(!editing())),
    "ctrl+tab": shortcut(() => cycleTab(1)),
    "ctrl+shift+tab": shortcut(() => cycleTab(-1)),
    "alt+left": shortcut(() => travel(-1)),
    "alt+right": shortcut(() => travel(1)),
  });

  const reindexAll = async () => {
    try {
      const count = await store.reindex();
      await refreshFolders();
      await refreshGraph();
      toast.success(tk("reindexDone", { count }));
    } catch (cause) {
      fail(cause);
    }
  };
  const maintain = async () => {
    if (!configured()) {
      useUIStore.getState().setSettingsTab("ai");
      return useUIStore.getState().openModal("settings");
    }
    maintaining.set(true);
    try {
      knowledgeDraft.set(await api.knowledgeMaintainPrepare());
      changed();
    } catch (cause) {
      fail(cause);
    } finally {
      maintaining.set(false);
    }
  };
  const adopt = async (entity: PendingEntity) => {
    try {
      await openPage(await store.adoptEntity(entity));
      void refreshGraph();
      changed();
    } catch (cause) {
      fail(cause);
    }
  };
  const side = (panel: "outline" | "backlinks" | "ai") => useWikiWorkspace.setState({ sidePanel: workspace().sidePanel === panel ? null : panel });
  const selectFolder = (path: string) => {
    folder.set(path);
    useWikiWorkspace.setState({ collapsed: useWikiWorkspace.getState().collapsed.filter((item) => !path.startsWith(item)), explorer: true });
  };
  let resizeFrom = 0;
  const resizer = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: () => (resizeFrom = useWikiWorkspace.getState().width),
    onPanResponderMove: (_, gesture) => useWikiWorkspace.setState({ width: Math.max(MIN_NAV_WIDTH, Math.min(MAX_NAV_WIDTH, resizeFrom + gesture.dx)) }),
  }).panHandlers;
  const quickRows = () => pages().filter((page) => `${page.title} ${page.path}`.toLocaleLowerCase().includes(quickQuery().toLocaleLowerCase())).slice(0, QUICK_LIMIT);
  const closeQuick = () => {
    quick.set(false);
    quickQuery.set("");
    quickIndex.set(0);
  };
  const openQuick = (path: string) => {
    void openPage(path);
    closeQuick();
  };
  const mergedGraph = computed(() => mergeKnowledgeGraph(graph(), useJournalStore().applications, useJournalStore().mocks, resumes(), { application: "未命名投递", interview: "面试", mockInterview: "模拟面试" }));
  /** 打开一个 [[链接]] 指向的笔记；同名多篇时交给快速打开让用户选。 */
  const link = (target: string) => {
    const path = resolveWikiTarget(pages(), active() || "", target);
    if (path) return void openPage(path);
    const needle = target.replace(/\.md$/, "");
    if (pages().filter((page) => page.title === needle || page.path.split("/").pop() === target).length <= 1) return void toast.error(`未找到笔记：${target}`);
    quickQuery.set(needle);
    quick.set(true);
    toast.info("有多篇同名笔记，请选择要打开的页面。");
  };
  const openFile = (path: string) => void api.knowledgeOpenFile(path).catch(fail);
  const followLink = (url: string) => {
    if (url.startsWith(WIKILINK_SCHEME)) return link(decodeURI(url.slice(WIKILINK_SCHEME.length)));
    if (/^https?:|^mailto:/.test(url)) return void openUrl(url);
    const file = active() && (/^\.\.?\//.test(url) || /^(raw|materials|skills)\//.test(url)) ? resolveWikiFile(active()!, url) : null;
    if (file) openFile(file);
  };
  const jump = (index: number) => {
    if (editing()) setEditing(false);
    // 第一段没有标题时（正文以普通段落开头），标题段从第二段算起。
    const offset = sections()[0]?.heading === false ? 1 : 0;
    requestAnimationFrame(() => scroll?.scrollTo({ y: sectionTops.get(index + offset) ?? 0, animated: true }));
  };
  const searchTag = (tag: string) => {
    explorerMode.set("search");
    query.set(`#${tag}`);
    useWikiWorkspace.setState({ explorer: true });
  };
  const links = (paths: string[], empty: string) => (
    <If when={paths.length > 0} else={<Text class="text-[11px] leading-6 text-app-text-muted">{empty}</Text>}>
      <View class="gap-1">
        <Each of={paths}>{(path) => <RelatedRow icon="fileText" onPress={() => link(path())}>{titleOf(path())}</RelatedRow>}</Each>
      </View>
    </If>
  );
  const applyAssistant = async (actions: api.WorkspaceAction[]) => {
    for (const action of actions) {
      if (action.kind !== "wiki") throw Error("这里只能维护Wiki内容页");
      if (useKnowledgeStore.getState().drafts[action.targetId] !== undefined) throw Error("相关页面有未保存正文，请先保存再重新整理");
    }
    await api.knowledgeApplyDraft((await api.knowledgeProposeEdit(actions)).id);
    await store.load();
    if (active() && !graphActive()) await store.select(active()!);
    await refreshGraph();
    changed();
  };
  const resolveConflict = async (choice: "disk" | "draft") => {
    const current = conflict()!;
    if (useKnowledgeStore.getState().drafts[current.path] !== current.draft) throw Error("草稿又有变化，请先关闭此窗口核对");
    if (choice === "draft") await api.knowledgeWrite(current.path, current.text, current.onDisk);
    store.clearSavedDraft(current.path, current.draft as string | PurposeFields | undefined);
    if (useWikiWorkspace.getState().active === current.path) await store.select(current.path);
    await store.load();
    await refreshGraph();
    toast.success(choice === "draft" ? "草稿已保存" : "已使用磁盘版本");
  };

  return (
    <View testID="wiki" class="min-h-0 flex-1 flex-row overflow-hidden rounded-[10px] border border-app-border bg-app-surface">
      <If when={workspace().explorer}>
        <View class="shrink-0 border-r border-app-border bg-app-surface-muted" style={{ width: workspace().width }}>
          <WikiExplorer
            pages={pages()}
            folders={folders()}
            selected={active()}
            drafts={knowledge().drafts}
            mode={explorerMode()}
            setMode={explorerMode.set}
            query={query()}
            setQuery={query.set}
            hits={hits()}
            searching={searching() || (explorerMode() === "search" && !!query().trim() && !query().startsWith("#") && resultQuery() !== query().trim())}
            onOpen={(path) => void openPage(path)}
            onFolder={folder.set}
            onNew={() => create.set("note")}
            onNewFolder={() => create.set("folder")}
          />
          <View {...resizer} accessibilityLabel="调整Wiki目录宽度" class="absolute top-0 right-[-2px] bottom-0 w-[5px] hover:bg-app-accent/60" />
        </View>
      </If>
      <View class="min-h-0 min-w-0 flex-1">
        <View class="h-[37px] shrink-0 flex-row items-center gap-[3px] border-b border-app-border bg-app-surface-muted px-1.5">
          <Button variant="ghost" size="icon-xs" icon="panelLeft" label="文件目录" onPress={() => useWikiWorkspace.setState({ explorer: !workspace().explorer })} />
          <Scroll horizontal class="min-w-0 flex-1 self-stretch">
            <Sortable items={workspace().tabs} itemKey={(path) => path} class="h-full flex-row gap-0.5" onMove={(from, to) => workspace().setTabs(reorderWikiTabs(workspace().tabs, workspace().tabs[from], workspace().tabs[to]))}>
              {(path, _index, handle) => (
                <View
                  {...handle}
                  class={`mt-[3px] h-[33px] max-w-[210px] min-w-[105px] flex-row items-center gap-0.5 rounded-t-[7px] border border-b-0 pr-1 ${path() === active() ? "border-app-border bg-app-surface" : "border-transparent hover:bg-app-hover"}`}
                >
                  <BaseButton selected={path() === active()} accessibilityLabel={titleOf(path())} onPress={() => void openPage(path())} class="h-full min-w-0 flex-1 flex-row items-center gap-[7px] pr-[7px] pl-2.5 focus:outline-2 focus:outline-app-accent">
                    <Icon name={path() === GRAPH ? "network" : "fileText"} size={12} color={path() === active() ? "app-text" : "app-text-muted"} />
                    <Text class={`min-w-0 shrink truncate text-[11px] ${path() === active() ? "text-app-text" : "text-app-text-muted"}`}>{titleOf(path())}</Text>
                    {knowledge().drafts[path()] !== undefined ? <View accessibilityLabel="有未保存草稿" class="size-1.5 shrink-0 rounded-full bg-app-accent" /> : null}
                  </BaseButton>
                  <Button variant="ghost" size="icon-xs" icon="x" label={`关闭笔记 ${titleOf(path())}`} class="size-5" onPress={() => closeTab(path())} />
                </View>
              )}
            </Sortable>
          </Scroll>
          <Button variant="ghost" size="icon-xs" icon="plus" label="快速打开笔记 · ⌘O / Ctrl+O" onPress={() => quick.set(true)} />
          <Button testID="wiki-graph" variant="ghost" size="icon-xs" icon="network" label={GRAPH_TITLE} onPress={() => void openPage(GRAPH)} />
        </View>
        <View class="min-h-[42px] shrink-0 flex-row items-center gap-2 border-b border-app-border/55 px-2.5 py-1.5">
          <View class="shrink-0 flex-row gap-0.5">
            <Button variant="ghost" size="icon-xs" icon="arrowLeft" label="后退 · Alt+←" disabled={workspace().at <= 0} onPress={() => travel(-1)} />
            <Button variant="ghost" size="icon-xs" icon="arrowRight" label="前进 · Alt+→" disabled={workspace().at >= workspace().history.length - 1} onPress={() => travel(1)} />
          </View>
          <View accessibilityLabel="笔记路径" class="min-w-0 flex-1 flex-row items-center gap-1 overflow-hidden">
            <If when={active() && !graphActive()} else={<Text class="text-[11px] text-app-text-muted">{graphActive() ? GRAPH_TITLE : "求职 Wiki"}</Text>}>
              <Each of={wikiBreadcrumb(active() ?? "")} key={(part) => part.path}>
                {(part) => (
                  <>
                    <BaseButton onPress={() => selectFolder(part().path)} class="max-w-[100px] shrink-0 focus:outline-2 focus:outline-app-accent">
                      <Text class="truncate text-[11px] text-app-text-muted hover:text-app-text hover:underline">{part().label}</Text>
                    </BaseButton>
                    <View class="opacity-50">
                      <Icon name="chevronRight" size={12} color="app-text-muted" />
                    </View>
                  </>
                )}
              </Each>
              <Text class="min-w-0 flex-1 truncate text-[11px] text-app-text-muted">{selected()?.title || active() || ""}</Text>
            </If>
          </View>
          <View class="shrink-0 flex-row items-center gap-[3px]">
            <If when={selected()}>
              {(page) => (
                <>
                  <Button
                    variant={workspace().bookmarks.includes(page().path) ? "selected" : "ghost"}
                    size="icon-xs"
                    icon="bookmark"
                    label={workspace().bookmarks.includes(page().path) ? "取消收藏" : "收藏笔记"}
                    onPress={() => workspace().bookmark(page().path)}
                  />
                  <Button testID="wiki-edit" variant="ghost" size="sm" icon={editing() ? "bookOpen" : "pencil"} label="切换阅读 / 编辑 · ⌘E / Ctrl+E" disabled={!ready() || !!savingPath()} onPress={() => setEditing(!editing())}>
                    {editing() ? tk("read") : tk("edit")}
                  </Button>
                  <If when={editing()}>
                    <Button testID="wiki-save" variant="primary" size="sm" icon={savingPath() === active() ? "loaderCircle" : "save"} disabled={!ready() || !!savingPath()} onPress={() => void save()}>
                      {savingPath() === active() ? tk("saving") : tk("save")}
                    </Button>
                  </If>
                </>
              )}
            </If>
            <Button variant={workspace().sidePanel === "ai" ? "selected" : "ghost"} size="sm" icon="sparkles" onPress={() => side("ai")}>
              AI 助手
            </Button>
            <Button variant="ghost" size="icon-xs" icon="panelRight" label="大纲与反向链接" onPress={() => side("outline")} />
            <Menu
              trigger={<Button variant="ghost" size="icon-xs" icon="ellipsis" label="Wiki更多操作" />}
              items={[
                { label: "新建笔记", icon: "filePlus", onSelect: () => create.set("note") },
                { label: "快速打开笔记", icon: "search", onSelect: () => quick.set(true) },
                ...(selected() ? [{ label: "编辑笔记属性", icon: "pencil" as IconName, disabled: currentDraft() !== undefined || !ready(), onSelect: () => properties.set(true) }] : []),
                { label: "重新索引 / 读取外部修改", icon: "refreshCw", separated: true, onSelect: () => void reindexAll() },
                { label: maintaining() ? "正在检查" : "维护 Wiki", icon: "sparkles", disabled: maintaining(), onSelect: () => void maintain() },
                { label: "检查结构与链接", onSelect: () => void api.knowledgeLint().then((result) => lintIssues.set(result.issues), fail) },
                { label: "打开 Wiki 文件夹", icon: "folderOpen", onSelect: () => void api.knowledgeOpenVault().catch(fail) },
                ...(props.onAddSource ? [{ label: "导入来源资料", onSelect: props.onAddSource }] : []),
              ]}
            />
          </View>
        </View>
        <If when={graphActive()}>
          <View class="min-h-0 flex-1 p-3">
            <Each of={[`${mergedGraph().nodes.length}:${mergedGraph().edges.length}`]}>
              {() => (
                <KnowledgeGraph
                  nodes={mergedGraph().nodes}
                  edges={mergedGraph().edges}
                  onNodeClick={(node) => (node.id.startsWith("application:") || node.id.startsWith("interview:") ? navigate({ name: "insights" }) : link(node.id))}
                />
              )}
            </Each>
          </View>
        </If>
        <If when={!graphActive() && active() ? selected() : undefined}>
          {(page) => (
            <>
              <Scroll ref={scroll} class="min-h-0 min-w-0 flex-1" onScroll={({ offset }) => active() && positions.set(active()!, offset.y)}>
                <View testID="wiki-note" class="mx-auto w-full max-w-[810px] px-[52px] pt-[30px] pb-16">
                  <View class="mb-[15px] flex-row items-start gap-2">
                    <Text class="min-w-0 flex-1 text-[28px] leading-[1.4] font-[650] tracking-[-0.7px] text-app-text">{page().title}</Text>
                    <Button variant="ghost" size="icon-xs" icon="pencil" class="mt-1.5" label={currentDraft() !== undefined ? "先保存正文，再修改属性" : "编辑标题与标签"} disabled={currentDraft() !== undefined || !ready()} onPress={() => properties.set(true)} />
                  </View>
                  <View testID="wiki-properties" class="mb-[26px] border-b border-app-border pb-2.5">
                    <BaseButton onPress={() => useWikiWorkspace.setState({ propertiesOpen: !workspace().propertiesOpen })} class="flex-row items-center gap-1.5 focus:outline-2 focus:outline-app-accent">
                      <Icon name={workspace().propertiesOpen ? "chevronDown" : "chevronRight"} size={12} color="app-text-muted" />
                      <Text class="text-[11px] font-[550] text-app-text-muted">笔记属性</Text>
                      <Text class="ml-auto text-[10px] text-app-text-muted">{`${TYPE_NAMES[page().type] || "笔记"}${page().tags.length ? ` · ${page().tags.length} 个标签` : ""}`}</Text>
                    </BaseButton>
                    <If when={workspace().propertiesOpen}>
                      <View class="gap-[9px] px-[3px] pt-3 pb-[3px]">
                        <PropertyRow label="类型" icon="fileText">
                          <Text class="text-xs text-app-text">{TYPE_NAMES[page().type] || page().type}</Text>
                        </PropertyRow>
                        <PropertyRow label="标签" icon="hash">
                          <If when={page().tags.length > 0} else={<Text class="text-xs text-app-text-muted">暂无标签</Text>}>
                            <View class="flex-row flex-wrap gap-1">
                              <Each of={page().tags}>
                                {(tag) => (
                                  <BaseButton onPress={() => searchTag(tag())} class="max-w-full rounded bg-app-accent-soft px-1.5 py-0.5">
                                    <Text class="text-[11px] text-app-accent">{`#${tag()}`}</Text>
                                  </BaseButton>
                                )}
                              </Each>
                            </View>
                          </If>
                        </PropertyRow>
                        <PropertyRow label="更新于">
                          <Text class="text-xs text-app-text">{formatWikiTimestamp(page().updated)}</Text>
                        </PropertyRow>
                        <PropertyRow label="来源" icon="link2">
                          <If when={page().sources.length > 0} else={<Text class="text-xs text-app-text-muted">暂无直接来源</Text>}>
                            <View class="items-start gap-1">
                              <Each of={page().sources}>
                                {(path) => (
                                  <BaseButton onPress={() => (pages().some((item) => item.path === path()) ? link(path()) : openFile(path()))} class="max-w-full">
                                    <Text class="truncate text-xs text-app-accent hover:underline">{pages().find((item) => item.path === path())?.title || path().split("/").pop() || path()}</Text>
                                  </BaseButton>
                                )}
                              </Each>
                            </View>
                          </If>
                        </PropertyRow>
                        <Each of={wikiExtraProperties(knowledge().selectedContent)} key={(property) => property.key}>
                          {(property) => (
                            <PropertyRow label={PROPERTY_NAMES[property().key] || property().key}>
                              <If
                                when={/^https?:\/\//.test(property().value)}
                                else={<Text class="text-xs text-app-text">{["created", "published"].includes(property().key) ? formatWikiTimestamp(property().value) : property().value || "—"}</Text>}
                              >
                                <BaseButton onPress={() => void openUrl(property().value)} class="items-start">
                                  <Text class="text-xs text-app-accent underline">{property().value}</Text>
                                </BaseButton>
                              </If>
                            </PropertyRow>
                          )}
                        </Each>
                      </View>
                    </If>
                  </View>
                  <If when={dirty()}>
                    <View class="mb-4 flex-row items-center gap-1.5">
                      <View class="size-1.5 rounded-full bg-app-accent" />
                      <Text class="text-[10px] text-app-text-muted">{tk("draftPending")}</Text>
                    </View>
                  </If>
                  <If when={!ready()}>
                    <View class="items-center py-16">
                      <Icon name="loaderCircle" size={20} color="app-text-muted" />
                    </View>
                  </If>
                  <If when={ready() && editing()}>
                    <If
                      when={active() === "purpose.md"}
                      else={
                        <BaseInput
                          testID="wiki-editor"
                          multiline
                          accessibilityLabel={tk("edit")}
                          value={draftContent()}
                          onChange={({ value }) => active() && store.setDraft(active()!, value)}
                          class="min-h-[420px] font-mono text-xs leading-[1.9] text-app-text"
                        />
                      }
                    >
                      <View testID="wiki-editor" class="gap-5">
                        <Text class="text-xs leading-6 text-app-text-muted">{tk("purposeHint")}</Text>
                        <Each of={Object.keys(PURPOSE_HEADINGS) as (keyof PurposeFields)[]}>
                          {(key) => (
                            <View class="gap-2">
                              <Text class="text-xs font-medium text-app-text">{tk(`purpose${key()[0].toUpperCase()}${key().slice(1)}`)}</Text>
                              <Textarea class={key() === "constraints" || key() === "other" ? "min-h-24" : ""} value={purpose()[key()]} onChange={(value) => active() && store.setDraft(active()!, { ...purpose(), [key()]: value })} />
                            </View>
                          )}
                        </Each>
                      </View>
                    </If>
                  </If>
                  <If when={ready() && !editing()}>
                    <View testID="wiki-prose">
                      <Each of={sections()}>
                        {(section, index) => (
                          <View onLayout={({ bounds }) => sectionTops.set(index(), bounds.origin.y)}>
                            <TextView
                              markdown={section().text}
                              selectable
                              onLinkPress={({ url }) => followLink(url)}
                              classes={{
                                root: "gap-4 text-sm leading-[1.85] text-app-text",
                                heading: "font-semibold text-app-text",
                                heading1: "mt-6 text-2xl",
                                heading2: "mt-6 text-[19px]",
                                heading3: "mt-5 text-base",
                                link: "text-app-accent underline",
                                code: "rounded bg-app-hover px-1 font-mono text-xs",
                                codeBlock: "rounded-lg border border-app-border bg-app-surface-muted p-3 font-mono text-xs",
                                blockquote: "border-l-2 border-app-border pl-3.5 text-app-text-muted",
                                table: "rounded-lg border border-app-border",
                                tableCell: "border-app-border px-2 py-1 text-xs",
                                tableHeaderCell: "border-app-border bg-app-surface-muted px-2 py-1 text-xs font-semibold",
                              }}
                            />
                          </View>
                        )}
                      </Each>
                    </View>
                  </If>
                </View>
              </Scroll>
              <View class="h-[27px] shrink-0 flex-row items-center justify-between gap-3 border-t border-app-border px-3">
                <Text class="min-w-0 shrink truncate text-[10px] text-app-text-muted">{active() ?? ""}</Text>
                <Text class="shrink-0 text-[10px] text-app-text-muted">{`${dirty() ? "草稿已在本机保留" : editing() ? "编辑模式" : "阅读模式"} · ${stripFrontmatter(draftContent()).length} 字`}</Text>
              </View>
            </>
          )}
        </If>
        <If when={!graphActive() && !(active() && selected())}>
          <View testID="wiki-welcome" class="min-h-0 flex-1 items-center justify-center gap-[17px] p-6">
            <Icon name="bookOpen" size={32} color="app-text-muted" />
            <Text class="text-xl font-semibold text-app-text">从一篇笔记开始</Text>
            <Text class="text-center text-xs leading-[1.8] text-app-text-muted">在目录中打开笔记，或创建一篇自己的求职知识。</Text>
            <View class="flex-row flex-wrap justify-center gap-2">
              <Button variant="primary" size="sm" icon="filePlus" onPress={() => create.set("note")}>
                新建笔记
              </Button>
              <Button variant="outline" size="sm" icon="search" onPress={() => quick.set(true)}>
                打开笔记
              </Button>
            </View>
            <Text class="text-[11px] text-app-text-muted">⌘O / Ctrl+O 快速打开 · ⌘S / Ctrl+S 保存</Text>
            {knowledge().loading ? <Icon name="loaderCircle" size={16} color="app-text-muted" /> : null}
          </View>
        </If>
      </View>
      <If when={workspace().sidePanel}>
        <View testID="wiki-panel" class="min-h-0 shrink-0 border-l border-app-border bg-app-surface-muted" style={{ width: SIDE_WIDTH }}>
          <View accessibilityLabel="笔记辅助面板" class="h-[37px] shrink-0 flex-row items-center justify-between gap-[3px] border-b border-app-border px-2 py-1">
            <View class="flex-row gap-[3px]">
              <Each of={SIDE_TABS}>
                {(tab) => (
                  <BaseButton selected={workspace().sidePanel === tab().id} onPress={() => useWikiWorkspace.setState({ sidePanel: tab().id })} class="flex-row items-center gap-[5px] rounded-[5px] px-2 py-[5px] hover:bg-app-hover selected:bg-app-hover focus:outline-2 focus:outline-app-accent">
                    <Icon name={tab().icon} size={14} color={workspace().sidePanel === tab().id ? "app-text" : "app-text-muted"} />
                    <Text class={`text-[11px] ${workspace().sidePanel === tab().id ? "font-semibold text-app-text" : "text-app-text-muted"}`}>{tab().label}</Text>
                  </BaseButton>
                )}
              </Each>
            </View>
            <Button variant="ghost" size="icon-xs" icon="x" label="关闭Wiki辅助面板" onPress={() => useWikiWorkspace.setState({ sidePanel: null })} />
          </View>
          <Scroll class="min-h-0 flex-1">
            <View class="gap-5 p-3">
              <If when={workspace().sidePanel === "outline"}>
                <View>
                  <PanelHeading>当前笔记大纲</PanelHeading>
                  <If when={outline().length > 0} else={<Text class="text-[11px] leading-6 text-app-text-muted">笔记中的一级至三级标题会显示在这里。</Text>}>
                    <View class="gap-0.5">
                      <Each of={outline()}>
                        {(heading, index) => (
                          <BaseButton onPress={() => jump(index())} class="rounded py-[5px] pr-2 hover:bg-app-hover focus:outline-2 focus:outline-app-accent" style={{ paddingLeft: 8 + (heading().level - 1) * 10 }}>
                            <Text class="truncate text-[11px] text-app-text-muted">{heading().text}</Text>
                          </BaseButton>
                        )}
                      </Each>
                    </View>
                  </If>
                </View>
                <If when={selected()}>
                  <View>
                    <PanelHeading>关联概览</PanelHeading>
                    <RelatedRow icon="link2" onPress={() => side("backlinks")}>{`${inbound().length} 篇笔记链接到本页`}</RelatedRow>
                    <RelatedRow icon="network" onPress={() => void openPage(GRAPH)}>
                      在知识图谱中查看
                    </RelatedRow>
                  </View>
                </If>
              </If>
              <If when={workspace().sidePanel === "backlinks"}>
                <View>
                  <PanelHeading count={inbound().length}>反向链接</PanelHeading>
                  {links(inbound(), "还没有其他笔记链接到本页。保存引用问答时会自动建立回链。")}
                </View>
                <View>
                  <PanelHeading count={outgoing().length}>本页链接</PanelHeading>
                  {links(outgoing(), "本页尚未链接到其他笔记。可使用 [[笔记路径]] 建立关联。")}
                </View>
                <View>
                  <PanelHeading count={mentions().length}>未链接提及</PanelHeading>
                  {links(mentions().map((row) => row.path), "未发现包含当前标题的其他笔记。")}
                </View>
              </If>
              <If when={workspace().sidePanel === "ai"}>
                <View>
                  <PanelHeading>与知识对话</PanelHeading>
                  <Text class="mb-3 text-[11px] leading-6 text-app-text-muted">围绕当前笔记提问、综合来源，或提出整理要求。更新需审阅后采纳。</Text>
                  <WorkspaceAssistant
                    scope="wiki"
                    title="询问或维护Wiki"
                    placeholder="询问当前笔记，比较来源，或描述应怎样补充…"
                    examples={["综合已有面经，给我准备清单并引用依据", "补充当前页面的关联概念，保留不确定性"]}
                    context={() => ({ currentPath: graphActive() ? undefined : active(), hasUnsavedDraft: !!(active() && useKnowledgeStore.getState().drafts[active()!]) })}
                    targetLabel={(action) => pages().find((page) => page.path === action.targetId)?.title || "Wiki 内容页"}
                    onApply={applyAssistant}
                    onSaveAnswer={async (answer) => {
                      const path = await api.knowledgeSaveAnswer(answer);
                      await store.load();
                      await openPage(path);
                      await refreshGraph();
                      changed();
                    }}
                  />
                </View>
                <View>
                  <PanelHeading>知识维护</PanelHeading>
                  <Button variant="outline" size="sm" icon={maintaining() ? "loaderCircle" : "refreshCw"} class="w-full justify-start" disabled={maintaining()} onPress={() => void maintain()}>
                    {maintaining() ? "正在检查" : "维护 Wiki"}
                  </Button>
                  <Text class="mt-2 text-[10px] leading-5 text-app-text-muted">检查冲突、过时结论和知识空缺，生成待采纳更新。</Text>
                </View>
                <Each of={proposals()} key={(proposal) => proposal.id}>
                  {(proposal) => (
                    <KnowledgeProposalCard
                      path={proposal().path}
                      content={proposal().content}
                      reason={proposal().reason}
                      onResolved={(status) => {
                        const path = proposal().path;
                        useJournalStore.getState().resolveKnowledgeProposal(proposal().id);
                        if (status === "accepted") void store.load().then(() => openPage(path));
                      }}
                    />
                  )}
                </Each>
                <Each of={knowledge().pendingEntities} key={(entity) => entity.type + entity.title}>
                  {(entity) => (
                    <View class="rounded-md border border-app-border p-3">
                      <Text class="text-xs font-semibold text-app-text">{entity().title}</Text>
                      <Text class="my-2 line-clamp-3 text-xs leading-6 text-app-text-muted">{entity().content}</Text>
                      <View class="flex-row gap-2">
                        <Button size="xs" variant="ghost" onPress={() => store.dismissEntity(entity())}>
                          忽略
                        </Button>
                        <Button size="xs" variant="primary" onPress={() => void adopt(entity())}>
                          采纳知识页
                        </Button>
                      </View>
                    </View>
                  )}
                </Each>
              </If>
            </View>
          </Scroll>
        </View>
      </If>
      <Dialog open={quick()} width={576} title="快速打开笔记" description="输入标题或路径，↑↓ 选择，Enter 打开。" closeLabel="关闭" onClose={closeQuick}>
        <BaseInput
          testID="wiki-quick"
          autoFocus
          accessibilityLabel="快速查找Wiki笔记"
          placeholder="查找笔记…"
          value={quickQuery()}
          submitBehavior="submit"
          onChange={({ value }) => {
            quickQuery.set(value);
            quickIndex.set(0);
          }}
          onSubmit={() => quickRows()[quickIndex()] && openQuick(quickRows()[quickIndex()].path)}
          onKeyPress={({ key }) => {
            const count = quickRows().length;
            if (count && (key === "ArrowDown" || key === "ArrowUp")) quickIndex.update((index) => (index + (key === "ArrowDown" ? 1 : -1) + count) % count);
          }}
          class="h-8 rounded-md border border-app-border bg-app-field px-3 text-xs text-app-text placeholder:text-app-text-muted focus:outline-2 focus:outline-offset-1 focus:outline-app-accent"
        />
        <Scroll class="max-h-80">
          <Each of={quickRows()} key={(page) => page.path}>
            {(page, index) => (
              <BaseButton selected={quickIndex() === index()} onPress={() => openQuick(page().path)} class="flex-row items-center gap-[9px] rounded-[5px] px-2 py-[9px] hover:bg-app-hover selected:bg-app-hover">
                <Icon name="fileText" size={14} color="app-text" />
                <View class="min-w-0 flex-1">
                  <Text class="truncate text-xs font-medium text-app-text">{page().title}</Text>
                  <Text class="truncate text-[10px] text-app-text-muted">{page().path}</Text>
                </View>
                {knowledge().drafts[page().path] !== undefined ? <Text class="shrink-0 text-[10px] text-app-accent">草稿</Text> : null}
              </BaseButton>
            )}
          </Each>
          <If when={quickRows().length === 0}>
            <Text class="py-6 text-center text-xs text-app-text-muted">没有找到笔记</Text>
          </If>
        </Scroll>
      </Dialog>
      <If when={create()}>
        {(kind) => (
          <Each of={[kind()]}>
            {() => (
              <WikiCreateDialog
                kind={kind()}
                folder={folder()}
                folders={folders()}
                pages={pages()}
                onClose={() => create.set(null)}
                onCreated={async (path) => {
                  const note = kind() === "note";
                  await refreshFolders();
                  selectFolder(note ? path.split("/").slice(0, -1).join("/") : path);
                  if (note) {
                    await store.load();
                    await openPage(path);
                    setEditing(true);
                  }
                  changed();
                }}
              />
            )}
          </Each>
        )}
      </If>
      <If when={properties() && ready() ? selected() : undefined}>
        {(page) => (
          <Each of={[page().path]}>
            {() => (
              <WikiPropertiesDialog
                page={page()}
                content={knowledge().selectedContent}
                suggestions={[...new Set(pages().flatMap((item) => item.tags))]}
                onClose={() => properties.set(false)}
                onSaved={async () => {
                  const path = page().path;
                  await store.load();
                  await store.select(path);
                  await refreshGraph();
                  changed();
                }}
              />
            )}
          </Each>
        )}
      </If>
      <If when={knowledgeDraft()}>
        {(draft) => (
          <Each of={[draft().id]}>
            {() => (
              <KnowledgeDraftDialog
                draft={draft()}
                onClose={() => knowledgeDraft.set(null)}
                onApplied={() => {
                  void store.load();
                  void refreshGraph();
                  changed();
                }}
              />
            )}
          </Each>
        )}
      </If>
      <If when={conflict()}>{(current) => <Each of={[current().path]}>{() => <WikiConflictDialog conflict={current()} onClose={() => conflict.set(null)} onResolve={resolveConflict} />}</Each>}</If>
      <Dialog
        open={lintIssues() !== null}
        title="结构与链接检查"
        description={lintIssues()?.length ? `${lintIssues()!.length} 项需要留意；检查不会直接修改笔记。` : "没有发现断链、重复标题或孤立知识页。"}
        closeLabel="关闭"
        onClose={() => lintIssues.set(null)}
      >
        <Scroll class="min-h-0 shrink">
          <View class="gap-2">
            <Each of={lintIssues() ?? []}>{(issue) => <Text class="rounded-md bg-app-surface-muted p-2 text-xs leading-6 text-app-text">{issue()}</Text>}</Each>
          </View>
        </Scroll>
      </Dialog>
    </View>
  );
}
