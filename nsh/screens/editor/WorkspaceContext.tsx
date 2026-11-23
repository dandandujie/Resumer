import { effect, Scroll, signal, Text, View } from "nsh";
import { localStorage } from "../../lib/local-storage";
import { getResumeWorkspace, type ResumeWorkspaceContext, type ResumeWorkspaceDetail, updateResumeWorkspace } from "../../lib/resume-workspace-api";
import { plainText } from "../../lib/resume-text";
import { navigate } from "../../lib/router";
import { useEditorStore } from "../../stores/editor-store";
import { useSettingsStore } from "../../stores/settings-store";
import { useUIStore } from "../../stores/ui-store";
import { Button } from "../../ui/Button";
import { Disclosure } from "../../ui/Controls";
import { Input, Textarea } from "../../ui/Field";
import { Dialog } from "../../ui/Overlay";

const EMPTY: ResumeWorkspaceContext = { goal: "", company: "", role: "", jobDescription: "" };
const GOAL_MAX = 4000;
const NAME_MAX = 200;
const REFERENCE_MAX = 40000;
/** 来源快照里不展示的字段：标识、排序与头像数据。 */
const HIDDEN_KEYS = ["id", "resumeId", "sectionId", "visible", "sortOrder", "createdAt", "updatedAt", "avatar"];
const draftKey = (resumeId: string) => `resumer_target_context:${resumeId}`;

/** 把一段内容里的可读文字逐条取出。 */
function sourceText(value: unknown): string[] {
  if (typeof value === "string") return value.trim() ? [plainText(value)] : [];
  if (Array.isArray(value)) return value.flatMap(sourceText);
  if (value && typeof value === "object") return Object.entries(value).filter(([key]) => !HIDDEN_KEYS.includes(key)).flatMap(([, child]) => sourceText(child));
  return [];
}

/** 编辑器顶部的归属条：基础简历或定向稿、来源状态，以及目标需求、创建时来源与「一起改」。 */
export function WorkspaceContext(props: { resumeId: string; originalDocument?: boolean }) {
  const detail = signal<ResumeWorkspaceDetail | null>(null);
  const error = signal("");
  const revision = signal(0);
  const editing = signal(false);
  const sourceOpen = signal(false);
  const detailsOpen = signal(false);
  const busy = signal(false);
  const context = signal<ResumeWorkspaceContext>(EMPTY);
  const draftNotice = signal("");
  let request = 0;
  effect(() => {
    revision();
    const current = ++request;
    getResumeWorkspace(props.resumeId).then(
      (value) => current === request && detail.set(value),
      (cause) => current === request && error.set(String(cause?.message || cause)),
    );
  });

  const saved = () => detail()?.context || EMPTY;
  /** 未保存的需求草稿：只在它所基于的已保存版本没变时才续用；读不出来的草稿视为没有。 */
  const cachedDraft = (): ResumeWorkspaceContext | null => {
    try {
      const cached = JSON.parse(localStorage.getItem(draftKey(props.resumeId)) || "null") as { before: string; context: ResumeWorkspaceContext } | null;
      return cached?.before === JSON.stringify(saved()) ? cached.context : null;
    } catch {
      return null;
    }
  };
  const edit = () => {
    context.set(cachedDraft() ?? saved());
    draftNotice.set("");
    editing.set(true);
  };
  const patch = (values: Partial<ResumeWorkspaceContext>) => {
    context.set({ ...context(), ...values });
    try {
      localStorage.setItem(draftKey(props.resumeId), JSON.stringify({ before: JSON.stringify(saved()), context: context() }));
      draftNotice.set("");
    } catch {
      draftNotice.set("需求暂存失败，离开前请保存或复制保留。");
    }
  };
  const save = async () => {
    if (busy() || !context().goal.trim()) return;
    busy.set(true);
    error.set("");
    try {
      await updateResumeWorkspace(props.resumeId, context());
      localStorage.removeItem(draftKey(props.resumeId));
      detail.set({ ...detail()!, context: context() });
      editing.set(false);
    } catch (cause) {
      error.set(String((cause as Error).message || cause));
    } finally {
      busy.set(false);
    }
  };
  const discuss = () => {
    const target = detail()?.context;
    if (!target) return;
    const configured = useSettingsStore.getState();
    if (!configured.aiApiKey.trim() || !configured.aiBaseURL.trim()) {
      useUIStore.getState().setSettingsTab("ai");
      useUIStore.getState().openModal("settings");
      return;
    }
    const editor = useEditorStore.getState();
    editor.setRightPaneTab("ai");
    editor.setPendingAiMessage({
      resumeId: props.resumeId,
      text: `请围绕这份定向稿已保存的需求，先说明与当前内容的关键差距，再给可审阅的改写提案。目标：${target.goal}\n公司：${target.company}\n岗位：${target.role}\n参考资料：${target.jobDescription}\n保留真实职责和事实，只修改当前定向稿；未知信息先询问，不编造，也不写入占位符。`,
    });
  };
  const retry = () => {
    detail.set(null);
    error.set("");
    revision.update((value) => value + 1);
  };
  const sourceNote = () => (detail()?.sourceMissing ? " · 来源已删除，快照保留" : detail()?.sourceChanged ? " · 来源有更新，本稿未自动同步" : "");

  return (
    <>
      <View class="shrink-0 flex-row flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-app-border bg-app-surface px-4 py-2">
        <If when={!(error() && !editing())} else={
          <View role="alert" class="flex-row flex-wrap items-center gap-2">
            <Text class="text-[11px] text-destructive">{`来源信息暂未读取：${error()}`}</Text>
            <Button size="xs" variant="outline" onPress={retry}>
              重试
            </Button>
          </View>
        }>
          <If when={detail()} else={<Text class="text-[11px] text-app-text-muted">正在读取简历归属…</Text>}>
            {(info) => (
              <>
                <View class="min-w-0 flex-1">
                  <Text class="line-clamp-2 text-[11px] font-medium text-app-text">
                    {info().context ? `定向稿 · ${info().context!.goal}` : "基础简历 · 长期维护的经历与事实"}
                  </Text>
                  <If when={info().context}>
                    <Text class="mt-0.5 text-[11px] text-app-text-muted">{`来源：${info().sourceTitle}${sourceNote()}`}</Text>
                  </If>
                </View>
                <View class="flex-row flex-wrap items-center gap-1">
                  <Button variant="ghost" size="xs" icon="arrowLeft" onPress={() => navigate({ name: "resumeWorkspace", id: info().baseMissing ? props.resumeId : info().baseResumeId })}>
                    定向改稿空间
                  </Button>
                  <If when={info().context}>
                    <Button variant="ghost" size="xs" icon="pencil" onPress={edit}>
                      目标需求
                    </Button>
                    <Button variant="ghost" size="xs" icon="fileText" onPress={() => sourceOpen.set(true)}>
                      创建时来源
                    </Button>
                    <If when={!props.originalDocument}>
                      <Button variant="outline" size="xs" icon="sparkles" onPress={discuss}>
                        一起改
                      </Button>
                    </If>
                  </If>
                </View>
              </>
            )}
          </If>
        </If>
      </View>
      <Dialog
        open={editing()}
        width={576}
        title="这份定向稿要解决什么需求？"
        description="需求会留在这份稿中，下次继续改时仍能找回。"
        closeLabel="关闭"
        onClose={() => !busy() && editing.set(false)}
      >
        <View class="gap-3">
          <View>
            <Text class="text-xs text-app-text">目标需求</Text>
            <Textarea label="目标需求" value={context().goal} disabled={busy()} onChange={(goal) => patch({ goal: goal.slice(0, GOAL_MAX) })} />
          </View>
          <Disclosure title="公司、岗位与参考资料" open={detailsOpen()} onToggle={() => detailsOpen.update((open) => !open)}>
            <View>
              <Text class="text-xs text-app-text">公司</Text>
              <Input label="公司" value={context().company} disabled={busy()} onChange={(company) => patch({ company: company.slice(0, NAME_MAX) })} />
            </View>
            <View>
              <Text class="text-xs text-app-text">岗位</Text>
              <Input label="岗位" value={context().role} disabled={busy()} onChange={(role) => patch({ role: role.slice(0, NAME_MAX) })} />
            </View>
            <View>
              <Text class="text-xs text-app-text">职位描述 / 参考资料</Text>
              <Textarea label="职位描述 / 参考资料" value={context().jobDescription} disabled={busy()} onChange={(jobDescription) => patch({ jobDescription: jobDescription.slice(0, REFERENCE_MAX) })} />
            </View>
          </Disclosure>
          <If when={error() || draftNotice()}>
            <Text role="alert" class="text-xs text-destructive">{error() || draftNotice()}</Text>
          </If>
          <Button variant="primary" size="sm" icon={busy() ? "loaderCircle" : undefined} class="self-start" disabled={busy() || !context().goal.trim()} onPress={() => void save()}>
            保存目标需求
          </Button>
        </View>
      </Dialog>
      <Dialog
        open={sourceOpen()}
        width={672}
        title={`${detail()?.sourceTitle ?? ""} · 创建时来源`}
        description="这是准备本稿时保留的内容，来源之后的修改不会覆盖它。"
        closeLabel="关闭"
        onClose={() => sourceOpen.set(false)}
      >
        <Scroll class="min-h-0 shrink">
          <Each of={detail()?.sourceSnapshot?.sections ?? []} key={(section) => section.id}>
            {(section) => (
              <View class="gap-2 border-t border-app-border py-3">
                <Text class="text-sm font-medium text-app-text">{section().title}</Text>
                <Each of={sourceText(section().content)} key="index">
                  {(line) => <Text class="text-xs leading-6 text-app-text-muted">{line()}</Text>}
                </Each>
              </View>
            )}
          </Each>
          <If when={detail()?.sourceSnapshot?.originalDocument}>
            <Text class="text-xs text-app-text-muted">原文档的来源文件已冻结保留；此处仅展示可读的结构化内容。</Text>
          </If>
        </Scroll>
      </Dialog>
    </>
  );
}
