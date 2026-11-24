import { effect, Scroll, signal, Text, View, windowSize } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import { type Application, useJournalStore } from "../../../stores/journal-store";
import { useResumeStore } from "../../../stores/resume-store";
import { Button } from "../../../ui/Button";
import { Icon } from "../../../ui/Icon";
import { confirm, Dialog } from "../../../ui/Overlay";
import { PAGE_SCROLLBAR } from "../../../ui/Scrollbars";
import { ApplicationEditor, MockItem } from "../../journal/ApplicationEditor";
import { STATUS_KEY } from "../../journal/labels";

const tj = (key: string) => t(`journal.${key}`);

/** 编辑器里的「投递记录」：只看这份简历投过哪里；全局视图在「求职动态」。 */
export function JournalDialog(props: { open: boolean; resumeId: string; onClose: () => void }) {
  const journal = useJournalStore.getState();
  const apps = () =>
    useJournalStore()
      .applications.filter((a) => a.resumeId === props.resumeId)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  const mocks = () =>
    useJournalStore()
      .mocks.filter((m) => m.resumeId === props.resumeId)
      .sort((a, b) => b.createdAt - a.createdAt);
  const view = signal<"apps" | "mocks">("apps");
  const selectedId = signal<string | null>(null);
  const selected = () => apps().find((a) => a.id === selectedId()) || null;

  effect(() => {
    if (props.open) void journal.hydrate();
  });
  // 打开时默认选中最近一条，省一次点击。
  effect(() => {
    if (props.open && !selectedId() && apps().length > 0) selectedId.set(apps()[0].id);
  });

  const create = async () => {
    const created = await journal.createApplication({ resumeId: props.resumeId });
    selectedId.set(created.id);
    view.set("apps");
  };
  const remove = async (app: Application) => {
    const agreed = await confirm({
      title: tj("deleteConfirmTitle"),
      description: [app.company, app.role].filter(Boolean).join(" · ") || tj("untitledCompany"),
      confirmLabel: t("common.delete"),
      cancelLabel: t("common.cancel"),
      destructive: true,
    });
    if (!agreed) return;
    if (selectedId() === app.id) selectedId.set(null);
    await journal.deleteApplication(app.id);
  };
  const resumeTitle = () => useResumeStore().currentResume?.title;

  return (
    <Dialog open={props.open} flush width={960} height={Math.min(760, windowSize().height - 64)} title={tj("title")} titleNote={resumeTitle()} closeLabel={t("common.cancel")} onClose={props.onClose}>
      <View class="min-h-0 flex-1 flex-row">
        <View class="w-60 shrink-0 border-r border-app-border">
          <View class="flex-row gap-1 p-2">
            <Each of={["apps", "mocks"] as const}>
              {(item) => (
                <BaseButton selected={view() === item()} onPress={() => view.set(item())} class="flex-1 flex-row items-center justify-center gap-1 rounded-md py-1.5 transition-colors hover:bg-app-hover selected:bg-app-selection focus:outline-2 focus:outline-app-accent">
                  <Icon name={item() === "apps" ? "briefcase" : "messagesSquare"} size={14} color={view() === item() ? "app-text" : "app-text-muted"} />
                  <Text class={`text-xs font-medium ${view() === item() ? "text-app-text" : "text-app-text-muted"}`}>{item() === "apps" ? tj("threadsTab") : tj("mocksTab")}</Text>
                  <Text class="text-[10px] text-app-text-muted">{String(item() === "apps" ? apps().length : mocks().length)}</Text>
                </BaseButton>
              )}
            </Each>
          </View>
          <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 flex-1 px-2 pb-2">
            <If when={view() === "apps"}>
              <If when={apps().length > 0} else={<View class="px-2 py-6"><Text class="text-center text-xs text-app-text-muted">{tj("threadEmpty")}</Text></View>}>
                <View class="gap-1">
                  <Each of={apps()} key={(app) => app.id}>
                    {(app) => (
                      <BaseButton
                        selected={app().id === selectedId()}
                        onPress={() => selectedId.set(app().id)}
                        class="items-stretch rounded-md border border-transparent px-2.5 py-2 transition-colors hover:bg-app-hover selected:border-app-text/30 selected:bg-app-surface-muted focus:outline-2 focus:outline-app-accent"
                      >
                        <Text class="truncate text-[13px] font-medium text-app-text">{app().company || tj("untitledCompany")}</Text>
                        <View class="mt-0.5 flex-row items-center justify-between gap-2">
                          <Text class="min-w-0 shrink truncate text-[11px] text-app-text-muted">{app().role || "—"}</Text>
                          <View class="shrink-0 rounded-full bg-app-surface-muted px-1.5 py-0.5">
                            <Text class="text-[10px] text-app-text-muted">{tj(STATUS_KEY[app().status])}</Text>
                          </View>
                        </View>
                      </BaseButton>
                    )}
                  </Each>
                </View>
              </If>
            </If>
            <If when={view() === "mocks"}>
              <If when={mocks().length > 0} else={<View class="px-2 py-6"><Text class="text-center text-xs text-app-text-muted">{tj("mockEmpty")}</Text></View>}>
                <View class="gap-1.5 pt-1">
                  <Each of={mocks()} key={(mock) => mock.id}>
                    {(mock) => <MockItem mock={mock()} onRemove={() => void journal.removeMock(mock().id)} />}
                  </Each>
                </View>
              </If>
            </If>
          </Scroll>
          <If when={view() === "apps"}>
            <View class="border-t border-app-border p-2">
              <Button testID="journal-add" size="sm" icon="plus" class="w-full" onPress={() => void create()}>
                {tj("addApplication")}
              </Button>
            </View>
          </If>
        </View>
        <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 min-w-0 flex-1">
          <View class="min-h-full p-5">
            <If when={view() === "mocks"}>
              <View class="m-auto px-6"><Text class="text-center text-sm text-app-text-muted">{tj("mocksHint")}</Text></View>
            </If>
            <If when={view() === "apps"}>
              <If
                when={selected()}
                else={
                  <View class="m-auto items-center gap-3">
                    <Text class="text-center text-sm text-app-text-muted">{tj("selectThread")}</Text>
                    <Button variant="outline" size="sm" icon="plus" onPress={() => void create()}>
                      {tj("addApplication")}
                    </Button>
                  </View>
                }
              >
                <Each of={[selectedId()!]}>{() => <ApplicationEditor app={selected()!} onDelete={() => void remove(selected()!)} onBeforeLaunchTool={props.onClose} />}</Each>
              </If>
            </If>
          </View>
        </Scroll>
      </View>
    </Dialog>
  );
}
