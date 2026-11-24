import { computed, effect, Scroll, signal, Text, token, View, WebView } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import * as api from "../../../lib/api";
import { zh } from "../../../lib/locale";
import { previewHtml } from "../../../lib/paper/render";
import { compareResumeVersions } from "../../../lib/resume-version-diff";
import { useEditorStore } from "../../../stores/editor-store";
import { useJournalStore } from "../../../stores/journal-store";
import { useResumeStore } from "../../../stores/resume-store";
import type { Resume } from "../../../types/resume";
import { Button } from "../../../ui/Button";
import { Input, SearchField, Select } from "../../../ui/Field";
import { Icon } from "../../../ui/Icon";
import { Dialog } from "../../../ui/Overlay";
import { PAGE_SCROLLBAR } from "../../../ui/Scrollbars";
import { toast } from "../../../ui/Toast";
import { OriginalDocumentCanvas } from "../OriginalDocument";

const EVENTS = new Set(["save", "manual", "import", "export", "apply", "interview", "ai_accept", "restore"]);
const FILTERS = ["all", "named", "save", "import", "export", "apply", "interview", "ai_accept", "restore"];
const NAME_LIMIT = 80;
const ORIGINAL_TEMPLATE = "original-docx";
const tv = (key: string, values?: Record<string, unknown>) => t(`versionHistory.${key}`, values);

const formatTime = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString(zh() ? "zh-CN" : "en-US", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
const eventLabel = (event: string) => (event === "interview" ? (zh() ? "面试练习" : "Interview practice") : tv(EVENTS.has(event) ? `event.${event}` : "event.other"));

/** 版本历史：左侧历史列表，右侧预览或与当前草稿对比；可命名留档、重命名、删除与恢复。 */
export function VersionHistoryDialog(props: { open: boolean; resumeId: string; onClose: () => void; onRestored: () => Promise<void> | void }) {
  const current = () => useResumeStore().currentResume;
  const applications = () => useJournalStore().applications;
  const versions = signal<api.ResumeVersionSummary[]>([]);
  const loading = signal(true);
  const selected = signal<string | null>(null);
  const detail = signal<api.ResumeVersionDetail | null>(null);
  const detailLoading = signal(false);
  const error = signal("");
  const detailError = signal("");
  const query = signal("");
  const filter = signal("all");
  const view = signal<"preview" | "compare">("preview");
  const form = signal<"new" | "rename" | null>(null);
  const name = signal("");
  const busy = signal(false);
  const confirming = signal<"restore" | "delete" | null>(null);
  // 关闭或重新打开后，仍在途的旧请求不得再写入界面。
  let generation = 0;
  let selectionRequest = 0;

  const contextOf = (version: api.ResumeVersionSummary): string => {
    if (version.event === "apply") {
      const application = applications().find((a) => a.resumeVersionId === version.id);
      const target = application ? [application.company, application.role].filter(Boolean).join(" · ") : version.label;
      return target ? tv("appliedTo", { target }) : "";
    }
    if (version.event === "export") return version.label ? tv("exportedAs", { format: version.label }) : "";
    if (version.events?.length)
      return version.events
        .filter((event) => event.event !== "manual")
        .map((event) => [eventLabel(event.event), event.label].filter(Boolean).join(" · "))
        .join(" / ");
    return version.event === "manual" ? "" : version.label || "";
  };
  const titleOf = (version: api.ResumeVersionSummary) =>
    version.name || (version.event === "manual" ? version.label : "") || contextOf(version) || eventLabel(version.event);
  const badgesOf = (version: api.ResumeVersionSummary) =>
    [...new Set((version.events?.length ? version.events : [{ event: version.event }]).map((event) => eventLabel(event.event)))].join(" · ");

  const selectVersion = async (id: string | null) => {
    const request = ++selectionRequest;
    selected.set(id);
    detail.set(null);
    detailError.set("");
    detailLoading.set(!!id);
    form.set(null);
    if (!id) return;
    try {
      const value = await api.getResumeVersion(id);
      if (request !== selectionRequest) return;
      if (!value || value.resumeId !== props.resumeId) throw new Error(tv("missing"));
      detail.set(value);
    } catch (cause) {
      if (request === selectionRequest) detailError.set(String((cause as Error).message || cause));
    } finally {
      if (request === selectionRequest) detailLoading.set(false);
    }
  };
  const load = async (preferred: string | null = null) => {
    const request = generation;
    loading.set(true);
    error.set("");
    try {
      const list = await api.listResumeVersions(props.resumeId);
      if (request !== generation) return;
      versions.set(list);
      await selectVersion(preferred && list.some((v) => v.id === preferred) ? preferred : null);
    } catch (cause) {
      if (request === generation) error.set(String((cause as Error).message || cause));
    } finally {
      if (request === generation) loading.set(false);
    }
  };

  effect(() => {
    generation++;
    selectionRequest++;
    if (!props.open) return;
    const pending = useEditorStore.getState().pendingVersionId;
    useEditorStore.getState().setPendingVersionId(null);
    query.set("");
    filter.set("all");
    view.set("preview");
    confirming.set(null);
    form.set(null);
    void load(pending);
  });

  const chosen = () => versions().find((v) => v.id === selected());
  const linked = () => !!selected() && applications().some((a) => a.resumeVersionId === selected());
  const preview = () => (selected() ? detail()?.snapshot : current()) as Resume | null | undefined;
  const changes = computed(() => {
    const snapshot = detail()?.snapshot as Resume | undefined;
    const draft = current();
    return snapshot && draft && snapshot.template !== ORIGINAL_TEMPLATE && draft.template !== ORIGINAL_TEMPLATE ? compareResumeVersions(snapshot, draft) : null;
  });
  const same = () => !!selected() && changes()?.length === 0;
  const visible = () =>
    versions().filter((version) => {
      const matches =
        filter() === "all" ||
        (filter() === "named" ? !!version.name || version.event === "manual" : version.event === filter() || !!version.events?.some((event) => event.event === filter()));
      const text = [titleOf(version), contextOf(version), version.resumeTitle, formatTime(version.createdAt)].join(" ").toLocaleLowerCase();
      return matches && text.includes(query().toLocaleLowerCase().trim());
    });

  const mutate = async (action: () => Promise<void>) => {
    busy.set(true);
    error.set("");
    try {
      await action();
    } catch (cause) {
      error.set(String((cause as Error).message || cause));
    } finally {
      busy.set(false);
    }
  };
  const saveName = () =>
    void mutate(async () => {
      const value = name().trim();
      if (!value || [...value].length > NAME_LIMIT) throw new Error(tv("nameInvalid"));
      const id = selected();
      if (form() === "new") {
        await useResumeStore.getState().flushPendingSave();
        const created = await api.createResumeVersion(props.resumeId, "manual", value);
        if (!created) throw new Error(tv("saveFailed"));
        query.set("");
        filter.set("all");
        await load(created);
        toast.success(tv("created"));
      } else if (id) {
        await api.renameResumeVersion(id, value);
        await load(id);
        toast.success(tv("renamed"));
      }
      form.set(null);
    });
  const restore = () =>
    void mutate(async () => {
      const id = selected();
      if (!id || !detail()) return;
      // 先等待所有草稿写入，再在核心事务里保护草稿并恢复；失败时保留对话框。
      await useResumeStore.getState().flushPendingSave();
      await api.restoreResumeVersion(id, tv("restoreLabel", { time: formatTime(Date.now() / 1000) }));
      await props.onRestored();
      confirming.set(null);
      props.onClose();
      toast.success(tv("restored"));
    });
  const remove = () =>
    void mutate(async () => {
      const id = selected();
      if (!id) return;
      await api.deleteResumeVersion(id);
      confirming.set(null);
      await load(null);
      toast.success(tv("deleted"));
    });

  const rowClass = (active: boolean) =>
    `rounded-lg border p-3 focus:outline-2 focus:outline-app-accent ${active ? "border-app-accent bg-app-surface" : "border-transparent hover:bg-app-hover"}`;

  return (
    <>
      <Dialog open={props.open} flush width={1200} height={850} headerClass="bg-app-surface py-4" icon="history" title={tv("title")} description={tv("description")} closeLabel={tv("done")} onClose={() => !busy() && props.onClose()}>
        <View class="shrink-0 flex-row flex-wrap items-center gap-2 border-b border-app-border px-4 py-3">
          <Button
            testID="version-create"
            size="sm"
            icon="plus"
            disabled={busy() || loading()}
            onPress={() => {
              name.set("");
              form.set("new");
            }}
          >
            {tv("create")}
          </Button>
          <Text class="min-w-0 flex-1 text-xs text-app-text-muted">{tv("policy")}</Text>
          <If when={form()}>
            <View class="w-full flex-row gap-2">
              <Input testID="version-name" autoFocus class="min-w-0 flex-1" label={tv("name")} placeholder={tv("namePlaceholder")} value={name()} disabled={busy()} onChange={(value) => name.set([...value].slice(0, NAME_LIMIT).join(""))} onSubmit={saveName} />
              <Button testID="version-name-save" variant="primary" size="sm" icon={busy() ? "loaderCircle" : "check"} disabled={busy() || !name().trim()} onPress={saveName}>
                {form() === "new" ? tv("create") : tv("rename")}
              </Button>
              <Button variant="ghost" size="icon-sm" icon="x" label={t("common.cancel")} disabled={busy()} onPress={() => form.set(null)} />
            </View>
          </If>
        </View>
        <If when={error() && !confirming()}>
          <View role="alert" class="shrink-0 flex-row items-center justify-between gap-2 border-b border-app-status-danger/30 bg-app-status-danger/10 px-4 py-2">
            <Text class="min-w-0 shrink text-sm text-app-status-danger">{error()}</Text>
            <Button variant="ghost" size="sm" disabled={busy()} onPress={() => void load(selected())}>
              {tv("retry")}
            </Button>
          </View>
        </If>
        <View class="min-h-0 flex-1 flex-row">
          <View class="w-[300px] shrink-0 border-r border-app-border bg-app-sidebar">
            <BaseButton
              testID="version-current"
              selected={!selected()}
              disabled={busy()}
              onPress={() => {
                void selectVersion(null);
                view.set("preview");
              }}
              class={`m-3 mb-2 flex-row items-center gap-3 ${rowClass(!selected())}`}
            >
              <Icon name="fileClock" size={20} color="app-accent" />
              <View class="min-w-0 shrink">
                <Text class="text-sm font-bold text-app-text">{tv("current")}</Text>
                <Text class="text-xs text-app-text-muted">{useResumeStore().isDirty ? tv("unsavedDraft") : tv("savedDraft")}</Text>
              </View>
            </BaseButton>
            <View class="flex-row gap-2 px-3 pb-2">
              <SearchField class="h-9 min-w-0 flex-1 gap-1 rounded-md bg-app-surface px-2" iconTone="app-text" placeholder={tv("search")} value={query()} onChange={query.set} />
              <Select class="max-w-28" label={tv("filterLabel")} value={filter()} options={FILTERS.map((value) => ({ value, label: value === "all" || value === "named" ? tv(`filter.${value}`) : eventLabel(value) }))} onChange={filter.set} />
            </View>
            <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 flex-1 px-2 pb-3">
              <If
                when={!loading()}
                else={
                  <View class="flex-row items-center gap-2 p-4">
                    <Icon name="loaderCircle" size={16} color="app-text" />
                    <Text class="text-xs text-app-text">{tv("loading")}</Text>
                  </View>
                }
              >
                <If when={visible().length > 0} else={<View class="p-4"><Text class="text-xs leading-6 text-app-text-muted">{versions().length ? tv("noResults") : tv("empty")}</Text></View>}>
                  <View class="gap-1">
                    <Each of={visible()} key={(version) => version.id}>
                      {(version) => (
                        <BaseButton selected={selected() === version().id} disabled={busy()} onPress={() => void selectVersion(version().id)} class={`items-start ${rowClass(selected() === version().id)}`}>
                          <Text class="text-sm font-medium text-app-text">{titleOf(version())}</Text>
                          <Text class="mt-1 text-[11px] text-app-text-muted tabular-nums">{formatTime(version().createdAt)}</Text>
                          <View class="mt-2 rounded bg-app-hover px-1.5 py-0.5">
                            <Text class="text-[10px] text-app-text">{badgesOf(version())}</Text>
                          </View>
                          {version().name && contextOf(version()) ? <Text class="mt-1 text-[11px] text-app-text-secondary">{contextOf(version())}</Text> : null}
                        </BaseButton>
                      )}
                    </Each>
                  </View>
                </If>
              </If>
            </Scroll>
          </View>
          <View class="min-h-0 min-w-0 flex-1">
            <View class="shrink-0 flex-row flex-wrap items-center justify-between gap-2 border-b border-app-border bg-app-surface px-4 py-3">
              <View class="min-w-0 flex-1">
                <Text class="text-sm font-semibold text-app-text">{chosen() ? titleOf(chosen()!) : tv("current")}</Text>
                <Text class="mt-1 text-xs text-app-text-muted">{chosen() ? formatTime(chosen()!.createdAt) : tv("currentHint")}</Text>
              </View>
              <If when={chosen()}>
                <View class="flex-row gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="pencil"
                    disabled={busy() || detailLoading() || !detail()}
                    onPress={() => {
                      name.set(chosen()!.name || titleOf(chosen()!));
                      form.set("rename");
                    }}
                  >
                    {tv("rename")}
                  </Button>
                  <Button size="sm" variant="ghost" icon="trash2" disabled={busy() || linked() || !detail()} onPress={() => confirming.set("delete")}>
                    {tv("delete")}
                  </Button>
                </View>
              </If>
            </View>
            <If when={selected()}>
              <View class="shrink-0 flex-row items-center justify-between gap-2 border-b border-app-border px-4 py-2">
                <View accessibilityLabel={tv("detailView")} class="flex-row gap-1">
                  <Each of={["preview", "compare"] as const}>
                    {(tab) => (
                      <BaseButton selected={view() === tab()} onPress={() => view.set(tab())} class="rounded-md px-3 py-1.5 selected:bg-app-hover focus:outline-2 focus:outline-app-accent">
                        <Text class={`text-xs ${view() === tab() ? "font-semibold text-app-text" : "text-app-text-muted"}`}>
                          {tv(tab()) + (tab() === "compare" && changes() ? ` · ${changes()!.length}` : "")}
                        </Text>
                      </BaseButton>
                    )}
                  </Each>
                </View>
                {same() ? <Text class="text-xs text-app-accent">{tv("identical")}</Text> : null}
              </View>
            </If>
            <If when={detailLoading()}>
              <View class="flex-1 items-center justify-center">
                <Icon name="loaderCircle" size={20} color="app-text" />
              </View>
            </If>
            <If when={!detailLoading() && detailError()}>
              <View role="alert" class="flex-1 items-start gap-3 p-5">
                <Text class="text-sm text-app-status-danger">{detailError()}</Text>
                <Button variant="outline" onPress={() => void selectVersion(selected())}>
                  {tv("retry")}
                </Button>
              </View>
            </If>
            <If when={!detailLoading() && !detailError() && view() === "compare" && selected()}>
              <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 flex-1 bg-app-surface-muted">
                <View testID="version-comparison" class="gap-3 p-4">
                  <If when={changes()} else={<Text class="text-sm leading-6 text-app-text">{tv("originalCompare")}</Text>}>
                    <If when={changes()!.length > 0} else={<View class="p-5"><Text class="text-sm text-app-text">{tv("noChanges")}</Text></View>}>
                      <Text class="text-xs text-app-text-muted">{tv("compareHint")}</Text>
                      <Each of={changes()!} key={(change) => change.key}>
                        {(change) => (
                          <View class="overflow-hidden rounded-lg border border-app-border bg-app-surface">
                            <View class="flex-row items-center gap-2 border-b border-app-border px-3 py-2">
                              <Text class="text-sm font-medium text-app-text">{change().title || tv(`change.${change().kind}`)}</Text>
                              {change().title ? <Text class="text-xs text-app-text-muted">{tv(`change.${change().kind}`)}</Text> : null}
                            </View>
                            <If
                              when={!["theme", "format"].includes(change().kind)}
                              else={<View class="p-3"><Text class="text-sm text-app-text-muted">{tv(`changeHint.${change().kind}`)}</Text></View>}
                            >
                              <View class="flex-row">
                                <Each of={["before", "after"] as const}>
                                  {(side) => (
                                    <View class={`min-w-0 flex-1 p-3 ${side() === "before" ? "border-r border-app-border" : ""}`}>
                                      <Text class="mb-2 text-[11px] font-semibold text-app-text-muted">{tv(side())}</Text>
                                      <Text class="text-xs leading-6 text-app-text">
                                        {change().kind === "visibility" ? tv(change()[side()] === "true" ? "visible" : "hidden") : change()[side()] || "—"}
                                      </Text>
                                    </View>
                                  )}
                                </Each>
                              </View>
                            </If>
                          </View>
                        )}
                      </Each>
                    </If>
                  </If>
                </View>
              </Scroll>
            </If>
            <If when={!detailLoading() && !detailError() && !(view() === "compare" && selected())}>
              <If when={preview()} else={<View class="flex-1 p-5"><Text class="text-sm text-app-text">{tv("selectVersion")}</Text></View>}>
                <If
                  when={preview()!.template !== ORIGINAL_TEMPLATE}
                  else={
                    <Each of={[selected() ?? "current"]}>{() => <OriginalDocumentCanvas resumeId={props.resumeId} versionId={selected() ?? undefined} readOnly />}</Each>
                  }
                >
                  <Each of={[`${selected() ?? "current"}:${preview()!.updatedAt}`]}>
                    {() => <WebView testID="version-preview" class="min-h-0 flex-1" html={previewHtml(preview()!, token("app-surface-muted"))} />}
                  </Each>
                </If>
              </If>
            </If>
          </View>
        </View>
        <View class="shrink-0 flex-row flex-wrap items-center justify-between gap-2 border-t border-app-border bg-app-surface px-4 py-3">
          <Text class="min-w-0 flex-1 text-xs text-app-text-muted">{linked() ? tv("linkedProtected") : tv("restoreSafety")}</Text>
          <Button size="sm" variant="outline" disabled={busy()} onPress={props.onClose}>
            {tv("done")}
          </Button>
          <If when={selected()}>
            <Button testID="version-restore" size="sm" icon="rotateCcw" disabled={busy() || detailLoading() || !detail() || same()} onPress={() => confirming.set("restore")}>
              {tv("restore")}
            </Button>
          </If>
        </View>
      </Dialog>
      <Dialog
        alert
        open={!!confirming()}
        title={confirming() === "delete" ? tv("deleteTitle") : tv("restoreConfirmTitle")}
        description={confirming() === "delete" ? tv("deleteBody") : tv("restoreConfirmBody")}
        closeLabel={t("common.cancel")}
        onClose={() => !busy() && confirming.set(null)}
        footer={
          <>
            <Button variant="outline" disabled={busy()} onPress={() => confirming.set(null)}>
              {t("common.cancel")}
            </Button>
            <Button testID="version-confirm" variant={confirming() === "delete" ? "destructive" : "primary"} icon={busy() ? "loaderCircle" : undefined} disabled={busy()} onPress={() => (confirming() === "delete" ? remove() : restore())}>
              {confirming() === "delete" ? tv("delete") : tv("restore")}
            </Button>
          </>
        }
      >
        {error() ? (
          <Text role="alert" class="text-sm text-app-status-danger">
            {error()}
          </Text>
        ) : null}
      </Dialog>
    </>
  );
}
