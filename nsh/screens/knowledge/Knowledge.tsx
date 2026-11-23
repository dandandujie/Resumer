import { cleanup, signal, Text, View } from "nsh";
import * as api from "../../lib/api";
import { listen } from "../../lib/native";
import { useKnowledgeStore } from "../../stores/knowledge-store";
import { useSettingsStore } from "../../stores/settings-store";
import { useUIStore } from "../../stores/ui-store";
import { hasUnsaved, useUnsavedStore } from "../../stores/unsaved-store";
import { Button, Segments } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { toast } from "../../ui/Toast";
import { PracticeReviewBoard } from "../practice/Reviews";
import { AudioWorkbench } from "./AudioWorkbench";
import { KnowledgeDraftDialog } from "./DraftDialog";
import { KnowledgeDraftMenu } from "./DraftMenu";
import { Library, type LibraryKind } from "./Library";
import { Wiki } from "./Wiki";

type KnowledgeView = "library" | "wiki" | "review";
interface Progress {
  stage: string;
  source: string;
  done: number;
  total: number;
}

/** 知识库：资料集（原始资料与 Skill）、求职 Wiki 与待复习三个视图。 */
export function Knowledge() {
  const view = signal<KnowledgeView>(useKnowledgeStore.getState().pendingOpen ? "wiki" : "library");
  const kind = signal<LibraryKind>("document");
  const hasCollections = signal(false);
  const createRequest = signal(0);
  const draft = signal<api.KnowledgeDraft | null>(null);
  const audio = signal<api.LibraryAsset | null>(null);
  const revision = signal(0);
  const task = signal("");
  const progress = signal<Progress | null>(null);
  const bump = () => revision.update((value) => value + 1);

  let unlisten: (() => void) | undefined;
  void listen<Progress>("knowledge-progress", ({ payload }) => progress.set(payload)).then((stop) => (unlisten = stop));
  cleanup(() => unlisten?.());

  /** 让 AI 生成一份待采纳的知识更新；同一时间只跑一个。 */
  const runKnowledge = async (label: string, work: () => Promise<api.KnowledgeDraft>) => {
    if (task()) return;
    const settings = useSettingsStore.getState();
    if (!(settings.aiApiKey.trim() && settings.aiBaseURL.trim())) {
      useUIStore.getState().setSettingsTab("ai");
      return useUIStore.getState().openModal("settings");
    }
    task.set(label);
    progress.set(null);
    try {
      draft.set(await work());
      toast.success("知识更新建议已保存在「待采纳」中");
      bump();
    } catch (cause) {
      toast.error(String((cause as Error)?.message || cause));
    } finally {
      task.set("");
      progress.set(null);
    }
  };
  /** 离开 Wiki 前，未保存的笔记草稿先确认。 */
  const switchView = (next: KnowledgeView) => (next !== "wiki" && hasUnsaved() ? useUnsavedStore.getState().ask(() => view.set(next)) : view.set(next));
  const addSource = () => {
    const open = () => {
      view.set("library");
      kind.set("document");
      createRequest.update((value) => value + 1);
    };
    if (hasUnsaved()) useUnsavedStore.getState().ask(open);
    else open();
  };

  return (
    <View testID="knowledge" class="min-h-0 flex-1 px-6 pt-3.5 pb-[22px]">
      <If when={view() === "library"}>
        <View class="mb-4 shrink-0 flex-row flex-wrap items-end justify-between gap-3.5">
          <View>
            <Text class="mb-[5px] text-[10px] font-semibold tracking-[1.2px] text-app-text-muted">KNOWLEDGE</Text>
            <Text class="text-[26px] leading-[1.3] font-[650] tracking-[-0.7px] text-app-text">知识库</Text>
            <Text class="mt-[5px] text-xs leading-[1.6] text-app-text-muted">按主题整理资料，用标签串联每一次准备。</Text>
          </View>
          <View class="flex-row flex-wrap items-center gap-1.5">
            <KnowledgeDraftMenu revision={revision()} onSelect={draft.set} />
            <If when={hasCollections()}>
              <Button variant="primary" size="sm" icon="plus" onPress={() => createRequest.update((value) => value + 1)}>
                {kind() === "skill" ? "上传 Skill" : "新建资料集"}
              </Button>
            </If>
          </View>
        </View>
      </If>
      <If when={task()}>
        <View class="mb-3 shrink-0 flex-row items-center gap-2 rounded-md bg-app-surface p-3">
          <Icon name="loaderCircle" size={16} color="app-text" />
          <Text class="text-xs text-app-text">{task()}</Text>
          <If when={progress()}>
            <Text class="min-w-0 shrink truncate text-xs text-app-text-muted">{`${progress()?.source} · ${(progress()?.done ?? 0) + 1}/${progress()?.total}`}</Text>
          </If>
        </View>
      </If>
      <View class={`shrink-0 flex-row flex-wrap items-center justify-between gap-2.5 ${view() === "wiki" ? "mb-2" : "mb-4"}`}>
        <Segments
          label="知识库视图"
          value={view()}
          options={[
            { value: "library", label: "资料集" },
            { value: "wiki", label: "求职 Wiki" },
            { value: "review", label: "待复习" },
          ]}
          onChange={switchView}
        />
        <If when={view() === "library"}>
          <Segments
            label="资料类型"
            value={kind()}
            options={[
              { value: "document", label: "资料文档", icon: "layers" },
              { value: "skill", label: "Skill 技能", icon: "sparkles" },
            ]}
            onChange={kind.set}
          />
        </If>
        <If when={view() === "wiki"}>
          <KnowledgeDraftMenu revision={revision()} onSelect={draft.set} />
        </If>
      </View>
      <If when={view() === "review"}>
        <PracticeReviewBoard />
      </If>
      <If when={view() === "wiki"}>
        <Wiki onChange={bump} onAddSource={addSource} />
      </If>
      <If when={view() === "library"}>
        <Library
          kind={kind()}
          createRequest={createRequest()}
          task={task()}
          revision={revision()}
          onCollections={hasCollections.set}
          onCompile={(label, id) => void runKnowledge(label, () => api.knowledgeCompilePrepare(id))}
          onAudio={audio.set}
          onOpenWiki={() => view.set("wiki")}
        />
      </If>
      <If when={draft()}>
        {(current) => (
          <Each of={[current().id]}>
            {() => (
              <KnowledgeDraftDialog
                draft={current()}
                onClose={() => {
                  draft.set(null);
                  bump();
                }}
                onApplied={() => {
                  bump();
                  void useKnowledgeStore.getState().load();
                }}
                onNext={draft.set}
              />
            )}
          </Each>
        )}
      </If>
      <If when={audio()}>
        {(asset) => (
          <Each of={[asset().id]}>
            {() => (
              <AudioWorkbench
                asset={asset()}
                onClose={() => audio.set(null)}
                onChanged={bump}
                onDraft={(value) => {
                  audio.set(null);
                  draft.set(value);
                  bump();
                }}
              />
            )}
          </Each>
        )}
      </If>
    </View>
  );
}
