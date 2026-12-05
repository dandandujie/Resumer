import { effect, Scroll, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import * as api from "../../lib/api";
import { useSettingsStore } from "../../stores/settings-store";
import { useUIStore } from "../../stores/ui-store";
import { Button, Segments } from "../../ui/Button";
import { Input, Textarea } from "../../ui/Field";
import { Icon } from "../../ui/Icon";
import { PAGE_SCROLLBAR } from "../../ui/Scrollbars";
import { toast } from "../../ui/Toast";

type SagMode = "search" | "ask" | "reader";

const describe = (error: unknown) => String((error as Error)?.message || error);

/**
 * SAG-Wiki 本地知识工作区：
 * - 零 LLM 预编译、零向量嵌入：直接挂载本地文件夹，SQLite 记录原文标题路径与行号位置
 * - 极速检索（无需 API Key）、`@` 指定文件引用问答、点击引用直达原文高亮行
 */
export function SagWorkspace() {
  const folders = signal<api.SagFolder[]>([]);
  const activeFolderId = signal<string>("");
  const documents = signal<api.SagDocument[]>([]);
  const docFilter = signal("");
  const pinnedDocIds = signal<string[]>([]);
  const loading = signal(true);
  const indexing = signal(false);
  const lastStats = signal<api.SagIndexStats | null>(null);

  const mode = signal<SagMode>("search");

  // 极速检索状态
  const searchQuery = signal("");
  const searching = signal(false);
  const hits = signal<api.SagEvidencePassage[] | null>(null);

  // 引用问答状态
  const question = signal("");
  const asking = signal(false);
  const askResult = signal<api.SagAskResult | null>(null);

  // 原文溯源查看器状态
  const reading = signal(false);
  const passageView = signal<api.SagPassageView | null>(null);

  const loadFolders = async () => {
    try {
      const list = await api.sagFolders();
      folders.set(list);
    } catch (cause) {
      toast.error(describe(cause));
    } finally {
      loading.set(false);
    }
  };

  const loadDocuments = async () => {
    try {
      const list = await api.sagDocuments(activeFolderId() || undefined, docFilter().trim() || undefined);
      documents.set(list);
    } catch (cause) {
      toast.error(describe(cause));
    }
  };

  effect(() => {
    void loadFolders();
  });

  effect(() => {
    activeFolderId();
    docFilter();
    void loadDocuments();
  });

  const addFolder = async () => {
    indexing.set(true);
    try {
      const res = await api.sagAddFolder();
      if (res.cancelled) return;
      if (res.stats) lastStats.set(res.stats);
      await loadFolders();
      if (res.folder) activeFolderId.set(res.folder.id);
      await loadDocuments();
      toast.success(
        res.folder
          ? `已挂载「${res.folder.name}」并索引 ${res.stats?.docsIndexed ?? 0} 篇文档（${res.stats?.elapsedMs ?? 0} ms）`
          : "已挂载本地文件夹",
      );
    } catch (cause) {
      toast.error(describe(cause));
    } finally {
      indexing.set(false);
    }
  };

  const removeFolder = async (folder: api.SagFolder) => {
    try {
      await api.sagRemoveFolder(folder.id);
      if (activeFolderId() === folder.id) activeFolderId.set("");
      pinnedDocIds.update((ids) => ids.filter((id) => !documents().some((d) => d.id === id && d.folderId === folder.id)));
      await loadFolders();
      await loadDocuments();
      toast.success(`已移除目录「${folder.name}」（本地原文件不受影响）`);
    } catch (cause) {
      toast.error(describe(cause));
    }
  };

  const reindex = async () => {
    indexing.set(true);
    try {
      const stats = await api.sagReindex(activeFolderId() || undefined);
      lastStats.set(stats);
      await loadFolders();
      await loadDocuments();
      toast.success(`索引完成：更新 ${stats.docsIndexed} 篇，跳过 ${stats.docsSkipped} 篇（${stats.elapsedMs} ms）`);
    } catch (cause) {
      toast.error(describe(cause));
    } finally {
      indexing.set(false);
    }
  };

  const togglePin = (docId: string) => {
    pinnedDocIds.update((ids) => (ids.includes(docId) ? ids.filter((id) => id !== docId) : [...ids, docId]));
  };

  const pinnedDocs = () => {
    const ids = new Set(pinnedDocIds());
    return documents().filter((d) => ids.has(d.id));
  };

  const runSearch = async () => {
    const q = searchQuery().trim();
    if (!q && pinnedDocIds().length === 0) {
      hits.set(null);
      return;
    }
    searching.set(true);
    try {
      const result = await api.sagSearch(q, activeFolderId() || undefined, pinnedDocIds(), 16);
      hits.set(result);
    } catch (cause) {
      toast.error(describe(cause));
    } finally {
      searching.set(false);
    }
  };

  const runAsk = async () => {
    const q = question().trim();
    if (!q) return;
    const settings = useSettingsStore.getState();
    if (!(settings.aiApiKey.trim() && settings.aiBaseURL.trim())) {
      useUIStore.getState().setSettingsTab("ai");
      useUIStore.getState().openModal("settings");
      return;
    }
    asking.set(true);
    try {
      const res = await api.sagAsk(q, activeFolderId() || undefined, pinnedDocIds());
      askResult.set(res);
    } catch (cause) {
      toast.error(describe(cause));
    } finally {
      asking.set(false);
    }
  };

  const openPassage = async (opts: { docId?: string; passageId?: string }) => {
    reading.set(true);
    mode.set("reader");
    try {
      const view = await api.sagReadPassage({ ...opts, contextLines: 16 });
      passageView.set(view);
    } catch (cause) {
      toast.error(describe(cause));
    } finally {
      reading.set(false);
    }
  };

  const totalDocs = () => folders().reduce((sum, f) => sum + f.docCount, 0);
  const totalPassages = () => folders().reduce((sum, f) => sum + f.passageCount, 0);

  return (
    <View testID="sag-workspace" class="min-h-0 flex-1 flex-row overflow-hidden rounded-[10px] border border-app-border">
      {/* 左侧：本地目录挂载 + 文档列表（支持 @ 勾选） */}
      <View class="w-[280px] shrink-0 border-r border-app-border bg-app-surface-muted">
        <View class="gap-2.5 border-b border-app-border p-3">
          <View class="flex-row items-center justify-between gap-2">
            <Text class="text-xs font-semibold text-app-text">本地知识目录</Text>
            <View class="flex-row items-center gap-1">
              <Button
                testID="sag-reindex"
                size="icon-xs"
                variant="ghost"
                icon={indexing() ? "loaderCircle" : "refreshCw"}
                label="重新索引"
                disabled={indexing()}
                onPress={() => void reindex()}
              />
              <Button
                testID="sag-add-folder"
                size="xs"
                variant="outline"
                icon="folderPlus"
                disabled={indexing()}
                onPress={() => void addFolder()}
              >
                添加文件夹
              </Button>
            </View>
          </View>

          <View class="gap-1">
            <BaseButton
              testID="sag-folder-all"
              selected={activeFolderId() === ""}
              onPress={() => activeFolderId.set("")}
              class="flex-row items-center justify-between rounded-md border border-transparent px-2.5 py-1.5 hover:bg-app-hover selected:border-app-accent selected:bg-app-accent-soft"
            >
              <View class="min-w-0 flex-1 flex-row items-center gap-2">
                <Icon name="layers" size={14} color="app-text" />
                <Text class="truncate text-xs font-medium text-app-text">全部目录</Text>
              </View>
              <Text class="text-[10px] text-app-text-muted">{`${totalDocs()} 篇`}</Text>
            </BaseButton>

            <Each of={folders()} key={(item) => item.id}>
              {(folder) => (
                <View class="flex-row items-center gap-1">
                  <BaseButton
                    testID={`sag-folder-${folder().id}`}
                    selected={activeFolderId() === folder().id}
                    onPress={() => activeFolderId.set(folder().id)}
                    class="min-w-0 flex-1 flex-row items-center justify-between rounded-md border border-transparent px-2.5 py-1.5 hover:bg-app-hover selected:border-app-accent selected:bg-app-accent-soft"
                  >
                    <View class="min-w-0 flex-1 flex-row items-center gap-2">
                      <Icon name={folder().isBuiltin ? "database" : "folder"} size={14} color="app-text-secondary" />
                      <Text class="truncate text-xs text-app-text">{folder().name}</Text>
                    </View>
                    <Text class="shrink-0 text-[10px] text-app-text-muted">{`${folder().docCount} 篇`}</Text>
                  </BaseButton>
                  <If when={!folder().isBuiltin}>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      icon="x"
                      label={`移除目录 ${folder().name}`}
                      onPress={() => void removeFolder(folder())}
                    />
                  </If>
                </View>
              )}
            </Each>
          </View>

          <Text class="text-[10px] text-app-text-muted">
            {lastStats()
              ? `零 LLM 索引 · ${totalPassages()} 个原文段落 · 最近耗时 ${lastStats()!.elapsedMs} ms`
              : `零 LLM 索引 · ${totalDocs()} 篇文档 · ${totalPassages()} 个原文段落`}
          </Text>
        </View>

        <View class="border-b border-app-border px-3 py-2">
          <Input
            label="筛选本地文档"
            placeholder="筛选文件名或标题…"
            value={docFilter()}
            onChange={docFilter.set}
          />
          <Text class="mt-1.5 text-[10px] text-app-text-muted">点击文件名看原文，点右侧 @ 可限定检索/问答范围</Text>
        </View>

        <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 flex-1">
          <View class="gap-1 p-2">
            <If when={!loading()} else={<View class="p-4"><Text class="text-xs text-app-text-muted">正在加载索引…</Text></View>}>
              <Each of={documents()} key={(item) => item.id}>
                {(doc) => {
                  const isPinned = () => pinnedDocIds().includes(doc().id);
                  return (
                    <View class="flex-row items-center gap-1">
                      <BaseButton
                        testID={`sag-doc-${doc().id}`}
                        selected={passageView()?.docId === doc().id && mode() === "reader"}
                        onPress={() => void openPassage({ docId: doc().id })}
                        class="min-w-0 flex-1 items-stretch rounded-md border border-transparent px-2.5 py-2 hover:bg-app-hover selected:border-app-accent selected:bg-app-accent-soft"
                      >
                        <Text class="truncate text-xs font-medium text-app-text">{doc().title}</Text>
                        <Text class="mt-0.5 truncate text-[10px] text-app-text-muted">{`${doc().relPath} · ${doc().lineCount} 行`}</Text>
                      </BaseButton>
                      <BaseButton
                        accessibilityLabel={`@ 限定文件 ${doc().title}`}
                        selected={isPinned()}
                        onPress={() => togglePin(doc().id)}
                        class="h-6 w-6 shrink-0 items-center justify-center rounded border border-app-border bg-app-surface hover:bg-app-hover selected:border-app-accent selected:bg-app-accent-soft"
                      >
                        <Text class={`text-[11px] font-semibold ${isPinned() ? "text-app-accent" : "text-app-text-muted"}`}>@</Text>
                      </BaseButton>
                    </View>
                  );
                }}
              </Each>
              <If when={documents().length === 0}>
                <View class="m-1 rounded-lg border border-dashed border-app-border p-4">
                  <Text class="text-xs leading-relaxed text-app-text-muted">
                    当前目录下还没有可索引文档。点击上方「添加文件夹」挂载任意 Obsidian、Markdown、PDF 或 DOCX 目录，原文件保持原地不动。
                  </Text>
                </View>
              </If>
            </If>
          </View>
        </Scroll>
      </View>

      {/* 右侧：极速检索 / 引用问答 / 原文溯源 */}
      <View class="min-h-0 min-w-0 flex-1 bg-app-bg">
        <View class="shrink-0 flex-row flex-wrap items-center justify-between gap-2 border-b border-app-border px-5 py-3">
          <Segments
            label="SAG 模式"
            value={mode()}
            options={[
              { value: "search", label: "极速检索", icon: "search" },
              { value: "ask", label: "引用问答", icon: "messagesSquare" },
              { value: "reader", label: "原文溯源", icon: "bookOpen" },
            ]}
            onChange={mode.set}
          />
          <If when={pinnedDocIds().length > 0}>
            <View class="flex-row flex-wrap items-center gap-1.5">
              <Text class="text-[11px] text-app-text-muted">已 @ 限定：</Text>
              <Each of={pinnedDocs()} key={(item) => item.id}>
                {(doc) => (
                  <BaseButton
                    onPress={() => togglePin(doc().id)}
                    class="flex-row items-center gap-1 rounded-full border border-app-accent/40 bg-app-accent-soft px-2 py-0.5"
                  >
                    <Text class="max-w-36 truncate text-[11px] text-app-accent">{`@${doc().title}`}</Text>
                    <Icon name="x" size={11} color="app-accent" />
                  </BaseButton>
                )}
              </Each>
            </View>
          </If>
        </View>

        {/* 模式 1：极速检索（零 API Key） */}
        <If when={mode() === "search"}>
          <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 flex-1">
            <View class="gap-4 p-5">
              <View class="gap-2 rounded-[10px] border border-app-border bg-app-surface p-4">
                <Text class="text-sm font-semibold text-app-text">原文证据极速检索</Text>
                <Text class="text-xs text-app-text-muted">
                  基于 SQLite 中英双语倒排索引 + 标题路径加权，无需调用大模型或向量库，毫秒级定位原文行号。
                </Text>
                <View class="mt-1 flex-row gap-2">
                  <Input
                    testID="sag-search-input"
                    class="min-w-0 flex-1"
                    label="检索本地原文"
                    placeholder="输入公司、项目、技术栈或面试问题关键词…"
                    value={searchQuery()}
                    onChange={searchQuery.set}
                    onSubmit={() => void runSearch()}
                  />
                  <Button
                    testID="sag-search-submit"
                    variant="primary"
                    icon={searching() ? "loaderCircle" : "search"}
                    disabled={searching()}
                    onPress={() => void runSearch()}
                  >
                    检索
                  </Button>
                </View>
              </View>

              <If when={hits()}>
                <View class="gap-2.5">
                  <Text class="text-xs text-app-text-muted">{`找到 ${hits()!.length} 条原文证据`}</Text>
                  <Each of={hits() ?? []} key={(item) => item.passageId}>
                    {(hit) => (
                      <BaseButton
                        onPress={() => void openPassage({ passageId: hit().passageId })}
                        class="items-stretch rounded-[10px] border border-app-border bg-app-surface p-3.5 transition-colors hover:border-app-accent/60 hover:bg-app-hover"
                      >
                        <View class="flex-row items-center justify-between gap-2">
                          <Text class="min-w-0 flex-1 truncate text-sm font-semibold text-app-text">{hit().title}</Text>
                          <View class="shrink-0 rounded bg-app-accent-soft px-2 py-0.5">
                            <Text class="text-[11px] font-medium text-app-accent">{`L${hit().lineStart}–L${hit().lineEnd}`}</Text>
                          </View>
                        </View>
                        <Text class="mt-1 truncate text-[11px] text-app-text-muted">
                          {hit().headingPath ? `${hit().folderName} / ${hit().relPath} · ${hit().headingPath}` : `${hit().folderName} / ${hit().relPath}`}
                        </Text>
                        <Text class="mt-2 line-clamp-4 text-xs leading-relaxed text-app-text-secondary">{hit().snippet}</Text>
                        <Text class="mt-2 text-[11px] font-medium text-app-accent">查看原文高亮行 →</Text>
                      </BaseButton>
                    )}
                  </Each>
                  <If when={hits()?.length === 0}>
                    <View class="rounded-[10px] border border-dashed border-app-border p-6">
                      <Text class="text-center text-xs text-app-text-muted">没有命中相关段落，请尝试更换关键词或挂载更多本地文件夹。</Text>
                    </View>
                  </If>
                </View>
              </If>
            </View>
          </Scroll>
        </If>

        {/* 模式 2：SAG2 引用问答 */}
        <If when={mode() === "ask"}>
          <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 flex-1">
            <View class="gap-4 p-5">
              <View class="gap-2.5 rounded-[10px] border border-app-border bg-app-surface p-4">
                <Text class="text-sm font-semibold text-app-text">带原文溯源的引用问答</Text>
                <Text class="text-xs text-app-text-muted">
                  查询时动态跨文档检索证据段落，回答中的每条引用均可点击直达原文精确行号。可在左侧点 @ 限定特定文件。
                </Text>
                <Textarea
                  testID="sag-ask-input"
                  label="向本地知识库提问"
                  class="min-h-20"
                  placeholder="例如：汇总我过去面试里被问到最多的系统设计问题和复盘结论…"
                  value={question()}
                  onChange={question.set}
                />
                <View class="flex-row items-center justify-between gap-2">
                  <Text class="text-[11px] text-app-text-muted">
                    {pinnedDocIds().length > 0 ? `仅检索已 @ 选中的 ${pinnedDocIds().length} 篇文档` : activeFolderId() ? "仅检索当前选中的目录" : "检索全部已挂载目录"}
                  </Text>
                  <Button
                    testID="sag-ask-submit"
                    variant="primary"
                    size="sm"
                    icon={asking() ? "loaderCircle" : "sparkles"}
                    disabled={asking() || !question().trim()}
                    onPress={() => void runAsk()}
                  >
                    {asking() ? "正在检索并作答…" : "基于原文作答"}
                  </Button>
                </View>
              </View>

              <If when={askResult()}>
                {(result) => (
                  <View class="gap-3 rounded-[10px] border border-app-border bg-app-surface p-4">
                    <Text class="text-xs font-semibold text-app-text-muted">{`问题：${result().question}`}</Text>
                    <Text class="text-sm leading-relaxed text-app-text">{result().answer}</Text>

                    <If when={result().citations.length > 0}>
                      <View class="mt-2 gap-2 border-t border-app-border pt-3">
                        <Text class="text-xs font-semibold text-app-text">{`原文引用（${result().citations.length}）`}</Text>
                        <Each of={result().citations}>
                          {(cite) => (
                            <BaseButton
                              onPress={() => void openPassage({ passageId: cite().passageId })}
                              class="items-stretch rounded-lg border border-app-border bg-app-surface-muted p-3 hover:border-app-accent/60 hover:bg-app-hover"
                            >
                              <View class="flex-row items-center justify-between gap-2">
                                <Text class="min-w-0 flex-1 truncate text-xs font-semibold text-app-text">
                                  {`${cite().title} · L${cite().lineStart}–L${cite().lineEnd}`}
                                </Text>
                                <Text class="shrink-0 text-[11px] text-app-accent">定位原文 →</Text>
                              </View>
                              <If when={cite().headingPath}>
                                <Text class="mt-0.5 truncate text-[10px] text-app-text-muted">{cite().headingPath}</Text>
                              </If>
                              <Text class="mt-1.5 text-xs leading-relaxed text-app-text-secondary">{`“${cite().quote}”`}</Text>
                            </BaseButton>
                          )}
                        </Each>
                      </View>
                    </If>
                  </View>
                )}
              </If>
            </View>
          </Scroll>
        </If>

        {/* 模式 3：原文溯源查看器（带行号与高亮） */}
        <If when={mode() === "reader"}>
          <If
            when={passageView()}
            else={
              <View class="flex-1 items-center justify-center p-8">
                <Icon name={reading() ? "loaderCircle" : "bookOpen"} size={32} color="app-text-muted" />
                <Text class="mt-3 text-sm font-medium text-app-text">{reading() ? "正在读取原文…" : "选择文档或引用查看原文"}</Text>
                <Text class="mt-1 text-xs text-app-text-muted">从左侧列表点选文档，或从检索结果 / 回答引用跳转至此。</Text>
              </View>
            }
          >
            {(view) => (
              <View class="min-h-0 flex-1">
                <View class="shrink-0 flex-row flex-wrap items-center justify-between gap-2 border-b border-app-border bg-app-surface px-5 py-3">
                  <View class="min-w-0 flex-1">
                    <Text class="truncate text-sm font-semibold text-app-text">{view().title}</Text>
                    <Text class="mt-0.5 truncate text-[11px] text-app-text-muted">
                      {view().headingPath
                        ? `${view().relPath} · ${view().headingPath} · 共 ${view().totalLines} 行`
                        : `${view().relPath} · 共 ${view().totalLines} 行`}
                    </Text>
                  </View>
                  <Button
                    size="sm"
                    variant="outline"
                    icon="externalLink"
                    onPress={() => void api.sagOpenDocument(view().docId).catch((cause) => toast.error(describe(cause)))}
                  >
                    打开本地原件
                  </Button>
                </View>

                <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 flex-1 bg-app-surface-muted/40">
                  <View class="p-4">
                    <Each of={view().lines} key={(line) => String(line.number)}>
                      {(line) => (
                        <View
                          class={`flex-row items-start gap-3 rounded px-2.5 py-0.5 ${
                            line().highlighted ? "border-l-2 border-app-accent bg-app-accent-soft" : ""
                          }`}
                        >
                          <Text class="w-10 shrink-0 text-right text-[11px] text-app-text-muted">{String(line().number)}</Text>
                          <Text class="min-w-0 flex-1 text-xs leading-6 text-app-text">{line().text || " "}</Text>
                        </View>
                      )}
                    </Each>
                  </View>
                </Scroll>
              </View>
            )}
          </If>
        </If>
      </View>
    </View>
  );
}
