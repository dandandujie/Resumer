import { computed, Scroll, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import type * as api from "../../lib/api";
import { buildWikiTree, wikiSearchExcerpt, type WikiTreeNode } from "../../lib/wiki-workspace";
import { useWikiWorkspace } from "../../stores/wiki-workspace-store";
import { Button } from "../../ui/Button";
import { Input } from "../../ui/Field";
import { Icon, type IconName } from "../../ui/Icon";
import { PAGE_SCROLLBAR } from "../../ui/Scrollbars";

export type ExplorerMode = "files" | "search" | "bookmarks";
const MODES: { id: ExplorerMode; label: string; icon: IconName; heading: string }[] = [
  { id: "files", label: "文件", icon: "folder", heading: "文件目录" },
  { id: "search", label: "搜索", icon: "search", heading: "全文搜索" },
  { id: "bookmarks", label: "收藏", icon: "bookmark", heading: "已收藏的笔记" },
];
const INDENT = 14;

/** 把命中的关键词标出来。 */
function Highlight(props: { text: string; query: string }) {
  const parts = () => {
    const terms = props.query.trim().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return [{ text: props.text, hit: false }];
    const pattern = new RegExp(`(${terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "ig");
    return props.text.split(pattern).map((text) => ({ text, hit: terms.some((term) => term.toLocaleLowerCase() === text.toLocaleLowerCase()) }));
  };
  return (
    <Text class="mt-1 line-clamp-2 text-[11px] leading-5 text-app-text">
      <Each of={parts()}>{(part) => <Text class={part().hit ? "bg-app-accent-soft text-app-accent" : ""}>{part().text}</Text>}</Each>
    </Text>
  );
}

type Row = { node: WikiTreeNode; depth: number } | { empty: string; depth: number };

/** Wiki 的导航栏：目录树、全文搜索与收藏三种方式找笔记。 */
export function WikiExplorer(props: {
  pages: api.KnowledgePageSummary[];
  folders: string[];
  selected: string | null;
  drafts: Record<string, unknown>;
  mode: ExplorerMode;
  setMode: (mode: ExplorerMode) => void;
  query: string;
  setQuery: (query: string) => void;
  hits: api.KnowledgeSearchHit[];
  searching: boolean;
  onOpen: (path: string) => void;
  onFolder: (path: string) => void;
  onNew: () => void;
  onNewFolder: () => void;
}) {
  const workspace = () => useWikiWorkspace();
  const tree = computed(() => buildWikiTree(props.pages, props.folders, workspace().sort));
  /** 目录树按展开状态摊平成一行行，缩进由层级决定。 */
  const treeRows = computed(() => {
    const collapsed = workspace().collapsed;
    const rows: Row[] = [];
    const walk = (nodes: WikiTreeNode[], depth: number) => {
      for (const node of nodes) {
        rows.push({ node, depth });
        if (!node.folder || collapsed.includes(node.path)) continue;
        if (node.children.length === 0) rows.push({ empty: node.path, depth: depth + 1 });
        else walk(node.children, depth + 1);
      }
    };
    walk(tree(), 0);
    return rows;
  });
  const pageRows = () => {
    if (props.mode === "bookmarks") return props.pages.filter((page) => workspace().bookmarks.includes(page.path));
    const needle = props.query.trim().toLocaleLowerCase();
    return props.pages.filter((page) =>
      needle.startsWith("#")
        ? page.tags.some((tag) => tag.toLocaleLowerCase().includes(needle.slice(1)))
        : `${page.title} ${page.path} ${page.summary}`.toLocaleLowerCase().includes(needle) || props.hits.some((hit) => hit.path === page.path),
    );
  };
  const current = () => MODES.find((mode) => mode.id === props.mode)!;
  const collapsed = (path: string) => workspace().collapsed.includes(path);

  return (
    <View testID="wiki-explorer" class="min-h-0 flex-1">
      <View accessibilityLabel="Wiki导航" class="h-[37px] shrink-0 flex-row items-center gap-[3px] border-b border-app-border px-2 py-1">
        <Each of={MODES}>
          {(mode) => (
            <BaseButton selected={props.mode === mode().id} onPress={() => props.setMode(mode().id)} class="flex-row items-center justify-center gap-[5px] rounded-[5px] px-2 py-[5px] hover:bg-app-hover selected:bg-app-hover focus:outline-2 focus:outline-app-accent">
              <Icon name={mode().icon} size={14} color={props.mode === mode().id ? "app-text" : "app-text-muted"} />
              <Text class={`text-[11px] ${props.mode === mode().id ? "font-semibold text-app-text" : "text-app-text-muted"}`}>{mode().label}</Text>
            </BaseButton>
          )}
        </Each>
      </View>
      <View class="h-10 shrink-0 flex-row items-center gap-0.5 border-b border-app-border px-2">
        <View class="mr-auto pl-1"><Text class="text-[11px] font-medium text-app-text-muted">{current().heading}</Text></View>
        <Button testID="wiki-new" variant="ghost" size="icon-xs" icon="filePlus" label="新建笔记" onPress={props.onNew} />
        <Button variant="ghost" size="icon-xs" icon="folderPlus" label="新建文件夹" onPress={props.onNewFolder} />
        <If when={props.mode === "files"}>
          <Button
            variant="ghost"
            size="icon-xs"
            icon="arrowDownAZ"
            label={workspace().sort === "name" ? "按名称排序（点按改为按更新时间）" : "按更新时间排序（点按改为按名称）"}
            onPress={() => useWikiWorkspace.setState({ sort: workspace().sort === "name" ? "updated" : "name" })}
          />
          <Button variant="ghost" size="icon-xs" icon="chevronsDownUp" label="折叠所有文件夹" onPress={() => useWikiWorkspace.setState({ collapsed: props.folders })} />
        </If>
      </View>
      <If when={props.mode === "search"}>
        <View class="shrink-0 border-b border-app-border p-2">
          <Input testID="wiki-search" autoFocus label="搜索Wiki笔记" placeholder="搜索全文，或 #标签…" value={props.query} onChange={props.setQuery} />
          <View class="mt-1.5 px-1"><Text class="text-[10px] text-app-text-muted">{props.searching ? "正在搜索全文…" : `${pageRows().length} 篇匹配`}</Text></View>
        </View>
      </If>
      <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 flex-1">
        <View accessibilityLabel={props.mode === "files" ? "Wiki文件目录" : undefined} class="px-[5px] py-1.5">
          <If
            when={props.mode === "files"}
            else={
              <>
                <Each of={pageRows()} key={(page) => page.path}>
                  {(page) => (
                    <BaseButton selected={props.selected === page().path} onPress={() => props.onOpen(page().path)} class="items-stretch rounded-md px-2 py-[9px] hover:bg-app-hover selected:bg-app-hover focus:outline-2 focus:outline-app-accent">
                      <View class="flex-row items-center gap-2">
                        <Icon name="fileText" size={12} color={props.selected === page().path ? "app-accent" : "app-text"} />
                        <Text class={`min-w-0 shrink truncate text-xs font-medium ${props.selected === page().path ? "text-app-accent" : "text-app-text"}`}>{page().title}</Text>
                      </View>
                      <Text class="mt-1 truncate text-[10px] text-app-text-muted">{page().path}</Text>
                      <If when={props.mode === "search"}>
                        <Highlight query={props.query} text={wikiSearchExcerpt(props.hits.find((hit) => hit.path === page().path)?.excerpt || page().summary, props.query)} />
                      </If>
                    </BaseButton>
                  )}
                </Each>
                <If when={pageRows().length === 0}>
                  <View class="p-5">
                    <Text class="text-xs leading-6 text-app-text-muted">
                      {props.searching ? "正在搜索全文…" : props.mode === "bookmarks" ? "收藏常用笔记，之后从这里直接打开。" : "没有匹配笔记。可以缩短关键词，或用 #标签 搜索。"}
                    </Text>
                  </View>
                </If>
              </>
            }
          >
            <Each of={treeRows()} key={(row) => ("node" in row ? row.node.path : `empty:${row.empty}`)}>
              {(row) => {
                const entry = row();
                if (!("node" in entry)) return <Text class="py-1 text-[10px] text-app-text-muted" style={{ paddingLeft: 28 + entry.depth * INDENT }}>空文件夹</Text>;
                const node = () => (row() as { node: WikiTreeNode }).node;
                const active = () => !node().folder && props.selected === node().path;
                // 选中的文件与展开的文件夹用正文色，图标随文字。
                const tone = () => (active() || (node().folder && !collapsed(node().path)) ? "app-text" : "app-text-muted");
                return (
                  <BaseButton
                    testID={node().folder ? undefined : `wiki-page-${node().path}`}
                    selected={active()}
                    accessibilityLabel={node().name}
                    onPress={() => {
                      if (!node().folder) return props.onOpen(node().path);
                      useWikiWorkspace.getState().toggleFolder(node().path);
                      props.onFolder(node().path);
                    }}
                    class="h-[30px] flex-row items-center gap-[5px] rounded-[5px] pr-[7px] hover:bg-app-hover selected:bg-app-accent-soft focus:outline-2 focus:outline-app-accent"
                    style={{ paddingLeft: 12 + entry.depth * INDENT }}
                  >
                    <If when={node().folder} else={<View class="ml-4 opacity-55"><Icon name="fileText" size={14} color={tone()} /></View>}>
                      <Icon name={collapsed(node().path) ? "chevronRight" : "chevronDown"} size={12} color={tone()} />
                      <Icon name={collapsed(node().path) ? "folder" : "folderOpen"} size={14} color={tone()} />
                    </If>
                    <Text class={`min-w-0 flex-1 truncate text-xs text-${tone()} ${active() ? "font-[550]" : ""}`}>{node().name}</Text>
                    {!node().folder && props.drafts[node().path] !== undefined ? <View accessibilityLabel="未保存草稿" class="size-1.5 shrink-0 rounded-full bg-app-accent" /> : null}
                  </BaseButton>
                );
              }}
            </Each>
          </If>
        </View>
      </Scroll>
      <View class="h-7 shrink-0 flex-row items-center justify-between gap-2 border-t border-app-border px-3">
        <Text class="text-[10px] text-app-text-muted">{`${props.pages.length} 篇笔记`}</Text>
        <BaseButton onPress={() => props.setMode("search")} class="focus:outline-2 focus:outline-app-accent">
          <Text class="text-[10px] font-medium text-app-accent">搜索</Text>
        </BaseButton>
      </View>
    </View>
  );
}
