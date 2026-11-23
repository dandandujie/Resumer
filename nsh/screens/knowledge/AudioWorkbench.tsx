import { cleanup, Scroll, signal, Text, View } from "nsh";
import * as api from "../../lib/api";
import { listen } from "../../lib/native";
import { useRecordingStore } from "../../stores/recording-store";
import { useSettingsStore } from "../../stores/settings-store";
import { useSpeechStore } from "../../stores/speech-store";
import { useUIStore } from "../../stores/ui-store";
import { Button } from "../../ui/Button";
import { Disclosure } from "../../ui/Controls";
import { Textarea } from "../../ui/Field";
import { confirm, Dialog } from "../../ui/Overlay";
import { toast } from "../../ui/Toast";

/** 资料库里的录音：原始录音 → 校对文字稿 → 提炼知识。每份录音新建一个实例。 */
export function AudioWorkbench(props: { asset: api.LibraryAsset; onClose: () => void; onDraft: (draft: api.KnowledgeDraft) => void; onChanged: () => void }) {
  const asset = props.asset;
  const key = `asset:${asset.id}`;
  const state = signal<api.AudioKnowledgeState | null>(null);
  const pending = signal(false);
  const error = signal("");
  const closeConfirm = signal(false);
  const progress = signal<{ done: number; total: number } | null>(null);
  const distillationOpen = signal(false);
  let alive = true;
  const job = () => useRecordingStore().jobs[key];
  const draft = () => useRecordingStore().drafts[key];
  const busy = () => pending() || !!job();
  const text = () => draft()?.transcript ?? state()?.transcript ?? "";
  const configured = () => Boolean(useSettingsStore().aiApiKey.trim() && useSettingsStore().aiBaseURL.trim());

  const loadState = () => api.libraryAudioState(asset.id).then((value) => alive && state.set(value), (cause) => alive && error.set(String(cause)));
  void loadState();
  let unlisten: (() => void) | undefined;
  void listen<{ id: string; done: number; total: number }>("recording-progress", ({ payload }) => {
    if (payload.id !== asset.id) return;
    if (payload.done < payload.total) return progress.set(payload);
    progress.set(null);
    void loadState();
  }).then((stop) => (unlisten = stop));
  cleanup(() => {
    alive = false;
    unlisten?.();
  });

  const setText = (transcript: string) => {
    if (transcript === state()?.transcript) useRecordingStore.getState().clear(key);
    else useRecordingStore.getState().edit(key, { transcript, roundId: null, assetId: asset.id });
  };
  const run = async (work: () => Promise<void>) => {
    pending.set(true);
    error.set("");
    try {
      await work();
    } catch (cause) {
      const message = (cause as Error)?.message || String(cause);
      if (alive) error.set(message);
      else toast.error(`后台任务未完成：${message}`);
    } finally {
      pending.set(false);
      progress.set(null);
    }
  };
  const save = async () => {
    await useRecordingStore.getState().save(key);
    state.set(await api.libraryAudioState(asset.id));
    props.onChanged();
  };
  const settings = (tab: string) => {
    useUIStore.getState().setSettingsTab(tab);
    useUIStore.getState().openModal("settings");
  };
  const transcribe = async () => {
    const config = useSpeechStore.getState().config;
    const agreed = await confirm({
      title: "开始录音转写？",
      description: `音频将发送到你配置的 ${config.baseUrl}，使用 ${config.model}；服务可能计费。${text() ? "将替换现有转写稿。" : "完成后请先校对，再进行知识提炼。"}`,
      confirmLabel: "开始转写",
      cancelLabel: "取消",
    });
    if (!agreed) return;
    await run(async () => {
      await save();
      useRecordingStore.getState().progress(key, { done: 0, total: 1 });
      try {
        state.set(await api.libraryAudioTranscribe(asset.id, config));
        props.onChanged();
      } finally {
        useRecordingStore.getState().progress(key, null);
      }
    });
  };
  const distill = () => {
    if (!configured()) return settings("ai");
    void run(async () => {
      await save();
      const result = await api.knowledgeDistillPrepare("asset", asset.id);
      if (alive) props.onDraft(result);
      else toast.success("提炼建议已保存在知识库「待采纳」中");
    });
  };
  const close = () => {
    // 有未保存的校对稿时先问；处理中不允许带着未保存的稿子关掉。
    if (busy() && draft()) return;
    if (draft()) return closeConfirm.set(true);
    props.onClose();
  };

  return (
    <>
      <Dialog open={useUIStore().activeModal !== "settings"} width={768} title={asset.filename} description="原始录音 → 校对文字稿 → 提炼知识 → 更新 Wiki。原文作为证据留存，提炼内容才进入常用检索。" closeLabel="关闭" onClose={close}>
        <Scroll class="min-h-0 shrink">
          <View testID="library-audio" class="gap-4">
            <View class="flex-row flex-wrap gap-2">
              <Button variant="outline" size="sm" icon="play" onPress={() => void api.libraryOpenOriginal(asset.id).catch((cause) => error.set(String(cause)))}>
                播放原件
              </Button>
              <Button variant="ghost" size="sm" icon="settings" onPress={() => settings("speech")}>
                语音服务
              </Button>
            </View>
            <View class="gap-2">
              <Text class="text-xs font-medium text-app-text">可校对的转写原文</Text>
              <Textarea label="资料录音转写稿" class="min-h-[300px] leading-6" value={text()} disabled={busy() || !state()} placeholder="可以转写录音，也可粘贴已有文字稿。人名、数字和专业词请先核对。" onChange={setText} />
            </View>
            <If when={state()?.distillation}>
              <Disclosure class="rounded-md bg-app-surface-muted p-3" tone="app-text" titleClass="font-medium" title={state()?.status === "ready" ? "已沉淀的知识" : "上次提炼（转写已变化，需要重新提炼）"} open={distillationOpen()} onToggle={() => distillationOpen.update((value) => !value)}>
                <Text class="text-xs leading-6 text-app-text">{state()?.distillation ?? ""}</Text>
              </Disclosure>
            </If>
            <If when={error()}>
              <Text role="alert" class="text-xs text-destructive">
                {error()}
              </Text>
            </If>
          </View>
        </Scroll>
        <View class="flex-row flex-wrap items-center gap-2 border-t border-app-border pt-3">
          <Button size="sm" variant="outline" icon={busy() && progress() ? "loaderCircle" : "audioLines"} disabled={busy() || !state()} onPress={() => void transcribe()}>
            {progress() ? `转写 ${progress()!.done}/${progress()!.total}` : text() ? "重新转写" : "转成文字"}
          </Button>
          <Button size="sm" variant="outline" disabled={busy() || !state() || text() === state()?.transcript} onPress={() => void run(save)}>
            保存校对稿
          </Button>
          <Button size="sm" variant="primary" icon={busy() && !progress() ? "loaderCircle" : "sparkles"} disabled={busy() || !text().trim()} onPress={distill}>
            {configured() ? "AI 提炼与沉淀" : "配置 AI 后提炼"}
          </Button>
          <If when={busy() && !draft()}>
            <Button variant="ghost" size="sm" onPress={props.onClose}>
              后台继续，先关闭
            </Button>
          </If>
          <Text class="text-[10px] text-app-text-muted">{busy() ? "离开页面任务继续；退出软件会中断，已完成分段可复用。" : "提炼覆盖全部转写分段，引用可核对。"}</Text>
        </View>
      </Dialog>
      <Dialog
        alert
        open={closeConfirm()}
        title="保存校对稿后关闭？"
        description="原始录音仍保留。校对稿保存后可用于AI提炼，不会直接作为知识发布。"
        closeLabel="继续校对"
        onClose={() => closeConfirm.set(false)}
        footer={
          <>
            <Button variant="ghost" onPress={() => closeConfirm.set(false)}>
              继续校对
            </Button>
            <Button
              variant="outline"
              onPress={() => {
                useRecordingStore.getState().clear(key);
                props.onClose();
              }}
            >
              不保存
            </Button>
            <Button variant="primary" onPress={() => void run(async () => (await save(), props.onClose()))}>
              保存并关闭
            </Button>
          </>
        }
      />
    </>
  );
}
