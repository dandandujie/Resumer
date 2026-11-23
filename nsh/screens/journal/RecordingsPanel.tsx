import { cleanup, signal, Text, View } from "nsh";
import * as api from "../../lib/api";
import { listen } from "../../lib/native";
import type { Application } from "../../stores/journal-store";
import { useJournalStore } from "../../stores/journal-store";
import { useRecordingStore } from "../../stores/recording-store";
import { useSettingsStore } from "../../stores/settings-store";
import { useSpeechStore } from "../../stores/speech-store";
import { useUIStore } from "../../stores/ui-store";
import { Button } from "../../ui/Button";
import { Select, Textarea } from "../../ui/Field";
import { Icon } from "../../ui/Icon";
import { confirm } from "../../ui/Overlay";
import { toast } from "../../ui/Toast";
import { KnowledgeDraftDialog } from "../knowledge/DraftDialog";

const NO_ROUND = "__none__";
const MEGABYTE = 1024 * 1024;
const describe = (error: unknown) => (error as { message?: string })?.message || String(error);

/** 面试录音：导入原件、转成可校对的文字稿，再提炼进知识库。每条投递一个实例。 */
export function RecordingsPanel(props: { application: Application; initialRoundId?: string | null }) {
  const application = props.application;
  const records = signal<api.InterviewRecording[]>([]);
  const selected = signal<string | null>(null);
  const loading = signal(false);
  const error = signal("");
  const pending = signal(false);
  const knowledgeDraft = signal<api.KnowledgeDraft | null>(null);
  const aiConfigured = () => Boolean(useSettingsStore().aiApiKey.trim() && useSettingsStore().aiBaseURL.trim());
  const store = () => useRecordingStore();

  const refresh = async () => {
    const rows = await api.recordingList(application.id);
    records.set(rows);
    return rows;
  };
  refresh().catch((cause) => error.set(describe(cause)));
  let unlisten: (() => void) | undefined;
  void listen<{ id: string; done: number; total: number }>("recording-progress", (event) => useRecordingStore.getState().progress(event.payload.id, event.payload)).then((stop) => (unlisten = stop));
  cleanup(() => unlisten?.());

  const current = () => records().find((r) => r.id === selected());
  const draft = () => (current() ? store().drafts[current()!.id] : undefined);
  const job = () => (current() ? store().jobs[current()!.id] : undefined);
  const text = () => draft()?.transcript ?? current()?.transcript ?? "";
  const roundId = () => (draft() ? draft()!.roundId : (current()?.roundId ?? null));
  const busy = () => pending() || !!job();
  const openSettings = (tab: string) => {
    useUIStore.getState().setSettingsTab(tab);
    useUIStore.getState().openModal("settings");
  };
  const run = async (work: () => Promise<void>) => {
    pending.set(true);
    error.set("");
    try {
      await work();
    } catch (cause) {
      error.set(describe(cause));
    } finally {
      pending.set(false);
    }
  };
  const edit = (id: string, patch: { transcript?: string; roundId?: string | null }) =>
    useRecordingStore.getState().edit(id, { applicationId: application.id, transcript: patch.transcript ?? text(), roundId: patch.roundId === undefined ? roundId() : patch.roundId });
  const save = async (id: string) => {
    await useRecordingStore.getState().save(id);
    await refresh();
  };
  const importRecording = async () => {
    loading.set(true);
    error.set("");
    try {
      await useJournalStore.getState().flushApplication(application.id);
      const imported = await api.recordingImport(application.id, props.initialRoundId || (application.interviews.length === 1 ? application.interviews[0].id : null));
      await refresh();
      if (imported[0]) selected.set(imported[0].id);
    } catch (cause) {
      error.set(describe(cause));
      await refresh().catch(() => undefined);
    } finally {
      loading.set(false);
    }
  };
  const transcribe = async (id: string) => {
    const config = useSpeechStore.getState().config;
    const replace = text() ? "重新转写会替换现有文字稿，请先保存需要保留的内容。" : "识别完成后可先校对，再用于复盘。";
    const agreed = await confirm({
      title: "开始录音转写？",
      description: `将把音频发送到 ${config.baseUrl || "尚未配置的服务"}，使用 ${config.model || "尚未配置的模型"}。服务可能计费。${replace}`,
      confirmLabel: "开始转写",
      cancelLabel: "取消",
    });
    if (!agreed) return;
    useRecordingStore.getState().progress(id, { done: 0, total: 1 });
    error.set("");
    try {
      await useRecordingStore.getState().save(id);
      await api.recordingTranscribe(id, config);
      await refresh();
      toast.success("转写完成，请先校对人名、数字和专业词");
    } catch (cause) {
      error.set(describe(cause));
      await refresh().catch(() => undefined);
    } finally {
      useRecordingStore.getState().progress(id, null);
    }
  };
  const remove = async (id: string) => {
    const agreed = await confirm({ title: "删除这段原始录音？", description: "将删除本机原件与该录音的转写稿。已加入知识库的资料仍保留。", confirmLabel: "删除", cancelLabel: "取消", destructive: true });
    if (!agreed) return;
    await run(async () => {
      await api.recordingDelete(id);
      useRecordingStore.getState().clear(id);
      await refresh();
      selected.set(null);
    });
  };
  const distill = (id: string) => {
    if (!aiConfigured()) return openSettings("ai");
    void run(async () => {
      await save(id);
      knowledgeDraft.set(await api.knowledgeDistillPrepare("recording", id));
      toast.success("提炼建议已保存在知识库「待采纳」中");
    });
  };
  const stateOf = (record: api.InterviewRecording) => (store().jobs[record.id] ? "转写中" : store().drafts[record.id] ? "待保存" : record.transcript ? "已转写" : "待转写");

  return (
    <View testID="recordings-panel" class="gap-3 rounded-xl border border-app-border bg-app-surface-muted/30 p-4">
      <View class="flex-row flex-wrap items-center justify-between gap-2">
        <View class="flex-row items-center gap-2">
          <Icon name="audioLines" size={16} color="app-text" />
          <Text class="text-sm font-semibold text-app-text">面试录音与文字稿</Text>
        </View>
        <View class="flex-row gap-2">
          <Button variant="ghost" size="sm" icon="settings" onPress={() => openSettings("speech")}>
            语音服务
          </Button>
          <Button variant="outline" size="sm" icon={loading() ? "loaderCircle" : "upload"} disabled={loading()} onPress={() => void importRecording()}>
            导入录音
          </Button>
        </View>
      </View>
      <Text class="text-xs leading-5 text-app-text-muted">录音 → 可校对文字稿 → 本次面试复盘 → 个人知识库。公司与岗位沿用当前记录；明确轮次时自动关联，其余可稍后选择。</Text>
      <If when={records().length === 0}>
        <View class="rounded-lg border border-dashed border-app-border p-4"><Text class="text-xs leading-6 text-app-text-muted">已有面试录音？直接导入即可，暂时不必配置转写服务。也可以先添加面试轮次，用文字记录。</Text></View>
      </If>
      <If when={records().length > 0}>
        <View class="flex-row flex-wrap gap-2">
          <Each of={records()} key={(record) => record.id}>
            {(record) => (
              <Button variant={record().id === selected() ? "selected" : "outline"} size="sm" icon="fileText" class="max-w-full shrink" onPress={() => selected.set(record().id)}>
                {`${record().filename}  ${stateOf(record())}`}
              </Button>
            )}
          </Each>
        </View>
      </If>
      <If when={current()}>
        {(record) => (
          <View testID="recording-detail" class="gap-3 border-t border-app-border pt-3">
            <View class="flex-row flex-wrap items-center justify-between gap-2">
              <Text class="text-xs text-app-text-muted">{`${(record().size / MEGABYTE).toFixed(1)} MB · 原件在本机保留`}</Text>
              <Button variant="ghost" size="sm" icon="play" onPress={() => void run(() => api.recordingOpen(record().id))}>
                播放原始录音
              </Button>
            </View>
            <View class="flex-row flex-wrap items-center gap-2">
              <Text class="text-xs text-app-text">关联轮次</Text>
              <Select
                size="sm"
                class="w-44"
                label="关联轮次"
                value={roundId() || NO_ROUND}
                disabled={busy()}
                options={[{ value: NO_ROUND, label: "稍后关联" }, ...application.interviews.map((r, i) => ({ value: r.id, label: r.round || `第 ${i + 1} 轮` }))]}
                onChange={(value) => edit(record().id, { roundId: value === NO_ROUND ? null : value })}
              />
            </View>
            <View class="gap-2">
              <Text class="text-xs text-app-text">转写稿 · 可校对，也可直接粘贴已有文字稿</Text>
              <Textarea label="录音转写稿" class="min-h-[240px] bg-app-surface text-sm leading-7" value={text()} disabled={busy()} placeholder="尚未转写。点击「转成文字」，或粘贴你已有的转写稿。" onChange={(value) => edit(record().id, { transcript: value })} />
            </View>
            <View class="flex-row flex-wrap gap-2">
              <Button size="sm" icon={job() ? "loaderCircle" : "audioLines"} disabled={busy()} onPress={() => void transcribe(record().id)}>
                {job() ? `转写中 ${job()!.done}/${job()!.total}` : record().transcript ? "重新转写" : "转成文字"}
              </Button>
              <Button size="sm" variant="outline" disabled={busy() || !draft()} onPress={() => void run(async () => (await save(record().id), void toast.success("已保存校对稿")))}>
                保存校对稿
              </Button>
              <Button size="sm" variant="primary" icon={pending() ? "loaderCircle" : undefined} disabled={busy() || !text().trim()} onPress={() => distill(record().id)}>
                {aiConfigured() ? "AI 提炼与复盘" : "配置 AI 后提炼"}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy()} onPress={() => void remove(record().id)}>
                删除录音
              </Button>
            </View>
            <If when={record().error}>
              <Text class="text-xs text-destructive">
                {`上次转写失败：${record().error}；原始录音已保留。${record().completedParts > 0 ? `已缓存 ${record().completedParts} 个分段，使用相同服务和模型重试时会复用。` : ""}`}
              </Text>
            </If>
          </View>
        )}
      </If>
      <If when={knowledgeDraft()}>
        {(draft) => <Each of={[draft().id]}>{() => <KnowledgeDraftDialog draft={draft()} onClose={() => knowledgeDraft.set(null)} onApplied={() => void refresh()} onNext={knowledgeDraft.set} />}</Each>}
      </If>
      <If when={error()}>
        <Text role="alert" class="text-xs leading-6 text-destructive">
          {error()}
        </Text>
      </If>
    </View>
  );
}
