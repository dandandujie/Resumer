import { signal, Text, View } from "nsh";
import * as api from "../../lib/work-notes-api";
import { useWorkNotesStore } from "../../stores/work-notes-store";
import type { WorkNote } from "../../types/work-notes";
import { Button, TextAction } from "../../ui/Button";
import { Checkbox, Disclosure } from "../../ui/Controls";
import { DateField, Input, Textarea } from "../../ui/Field";
import { Reveal } from "../../ui/Motion";
import { Menu } from "../../ui/Overlay";

const BODY_LIMIT = 12000;
const CONTEXT_LIMIT = 120;
const LABEL_PREVIEW = 30;

/** 一条随记：原话为主，AI 的整理折叠在后；可修改原话、请 AI 聊聊或删除。每条（每个修订）一个实例。 */
export function NoteCard(props: { note: WorkNote; selected: boolean; selectionVisible: boolean; showReply: boolean; onSelect: () => void; onChange: () => void }) {
  const note = props.note;
  const editing = signal(false);
  const body = signal(note.body);
  const context = signal(note.context);
  const date = signal(note.occurredOn);
  const deleting = signal(false);
  const busy = signal(false);
  const error = signal("");
  const detailsOpen = signal(false);
  const pending = () => useWorkNotesStore().pending[note.id];
  const analysisError = () => useWorkNotesStore().errors[note.id];
  const analyze = () => void useWorkNotesStore.getState().analyze(note);

  const run = async (action: () => Promise<unknown>) => {
    busy.set(true);
    error.set("");
    try {
      await action();
      editing.set(false);
      deleting.set(false);
      props.onChange();
    } catch (cause) {
      error.set((cause as Error)?.message || String(cause));
    } finally {
      busy.set(false);
    }
  };
  const startEdit = () => {
    body.set(note.body);
    context.set(note.context);
    date.set(note.occurredOn);
    editing.set(true);
  };
  const reply = () => (
    <>
      <Text class="text-xs leading-6 text-app-text">{note.analysis?.reply ?? ""}</Text>
      {note.analysis?.question ? <Text class="mt-1 text-xs leading-6 text-app-text-muted">{`${note.analysis.question} 想起来再记也行。`}</Text> : null}
    </>
  );

  return (
    <Reveal testID={`note-${note.id}`} class="min-w-0 rounded-lg border border-app-border bg-app-surface p-4">
      <View class="mb-2 flex-row items-center justify-between gap-2">
        <View class="min-w-0 flex-1 flex-row items-center gap-2">
          <If when={props.selectionVisible}>
            <Checkbox checked={props.selected} label={`选入回顾：${note.body.slice(0, LABEL_PREVIEW)}`} onChange={props.onSelect} />
          </If>
          <Text class="min-w-0 shrink text-[11px] text-app-text-muted">{`${note.context ? `${note.context} · ` : ""}${note.occurredOn}`}</Text>
        </View>
        <Menu
          trigger={<Button variant="ghost" size="icon-xs" icon="ellipsis" label="随记操作" disabled={busy() || editing()} />}
          items={[
            { label: "修改原话", onSelect: startEdit },
            ...(note.analysis ? [] : [{ label: "聊聊这段", disabled: pending(), onSelect: analyze }]),
            { label: "删除随记", destructive: true, onSelect: () => deleting.set(true) },
          ]}
        />
      </View>
      <If when={editing()} else={<Text class="text-sm leading-7 text-app-text">{note.body}</Text>}>
        <View class="gap-2">
          <Textarea label="修改原话" class="min-h-[120px]" value={body()} disabled={busy()} onChange={(value) => body.set(value.slice(0, BODY_LIMIT))} />
          <View class="flex-row gap-2">
            <If when={!note.experienceId}>
              <Input class="min-w-0 flex-1" label="所属经历" value={context()} disabled={busy()} onChange={(value) => context.set(value.slice(0, CONTEXT_LIMIT))} />
            </If>
            <DateField class="min-w-0 flex-1" label="记录日期" value={date()} onChange={(value) => date.set(value || note.occurredOn)} />
          </View>
          <View class="flex-row gap-2">
            <Button size="xs" disabled={busy() || !body().trim()} onPress={() => void run(() => api.saveNote({ ...note, body: body(), context: context(), occurredOn: date() }, note.revision))}>
              保存原话
            </Button>
            <Button size="xs" variant="ghost" disabled={busy()} onPress={() => editing.set(false)}>
              取消
            </Button>
          </View>
        </View>
      </If>
      <If when={note.analysis && !editing()}>
        <View class="mt-3">
          <If when={props.showReply}>
            <Reveal class="border-l-2 border-app-border pl-3">{reply()}</Reveal>
          </If>
          <Disclosure class="mt-2" titleClass="leading-6" contentClass="mt-2 gap-2" title={props.showReply ? "整理线索" : "看看当时的整理"} open={detailsOpen()} onToggle={() => detailsOpen.update((value) => !value)}>
            {props.showReply ? null : <View>{reply()}</View>}
            <Each of={note.analysis?.facts ?? []}>
              {(fact) => (
                <View>
                  <Text class="text-xs leading-6 text-app-text-muted">{fact().text}</Text>
                  <View class="border-l border-app-border pl-2"><Text class="text-[11px] leading-6 text-app-text-muted">{`原话：${fact().quote}`}</Text></View>
                </View>
              )}
            </Each>
          </Disclosure>
        </View>
      </If>
      <If when={pending()}>
        <Text class="mt-2 text-xs text-app-text-muted">原话已保存，正在整理…</Text>
      </If>
      <If when={deleting()}>
        <View class="mt-2 flex-row flex-wrap items-center gap-2">
          <Text class="text-xs text-app-text">删除这条原话及引用它的整理提案？</Text>
          <Button variant="destructive" size="xs" disabled={busy()} onPress={() => void run(() => api.deleteNote(note))}>
            确认删除
          </Button>
          <Button variant="ghost" size="xs" onPress={() => deleting.set(false)}>
            保留
          </Button>
        </View>
      </If>
      <If when={error() || analysisError()}>
        <View role="alert" class="mt-2 flex-row flex-wrap items-center gap-2">
          <Text class="shrink text-xs text-destructive">{error() || `原话已保存，暂时没能整理：${analysisError()}`}</Text>
          <If when={!error()}>
            <TextAction onPress={analyze}>重试整理</TextAction>
          </If>
        </View>
      </If>
    </Reveal>
  );
}
