import { type JSX, keymap, signal, Text, View } from "nsh";
import { Input as BaseInput } from "nsh/base";
import { localStorage } from "../../lib/local-storage";
import { localDay } from "../../lib/work-notes";
import * as api from "../../lib/work-notes-api";
import { useSettingsStore } from "../../stores/settings-store";
import { useUIStore } from "../../stores/ui-store";
import { useWorkNotesStore } from "../../stores/work-notes-store";
import type { WorkExperience, WorkNote } from "../../types/work-notes";
import { Button, TextAction } from "../../ui/Button";
import { Disclosure, Switch } from "../../ui/Controls";
import { DateField, Input, Textarea } from "../../ui/Field";
import { Menu } from "../../ui/Overlay";

interface Draft {
  id: string;
  body: string;
  context: string;
  occurredOn: string;
  /** 用户手动选过日期：之后不再自动跟到“今天”。 */
  datePinned?: boolean;
}
const DRAFT_KEY = "resumer_work_note_input";
const CONTEXT_KEY = "resumer_work_note_context";
const AUTO_KEY = "resumer_work_note_auto";
const BODY_LIMIT = 12000;
const CONTEXT_LIMIT = 120;

function readDraft(key: string): Draft {
  let value: Draft | null = null;
  try {
    value = JSON.parse(localStorage.getItem(key) || "null");
  } catch {
    // 暂存的输入读不出来：从空白输入开始，不阻断记录。
  }
  if (value && typeof value.body === "string" && typeof value.context === "string" && typeof value.id === "string" && typeof value.occurredOn === "string")
    return { ...value, occurredOn: value.body.trim() || value.datePinned ? value.occurredOn : localDay() };
  return { id: crypto.randomUUID(), body: "", context: localStorage.getItem(CONTEXT_KEY) || "", occurredOn: localDay() };
}

/** 随手记的输入区：先把原话保存在本机，AI 整理在保存之后。desktop 为桌面小窗里的紧凑形态。 */
export function NoteComposer(props: {
  experience?: WorkExperience;
  desktop?: boolean;
  /** 小窗“记录选项”里追加的内容。 */
  desktopOptions?: JSX.Element;
  onSaved?: (note: WorkNote) => void | Promise<void>;
}) {
  const experience = props.experience;
  const experienceContext = experience ? `${experience.company} · ${experience.position}` : undefined;
  const draftKey = experience ? `resumer_note_input:${props.desktop ? "desktop:" : ""}${experience.id}` : props.desktop ? "resumer_desktop_note_input" : DRAFT_KEY;
  const draft = signal<Draft>({ ...readDraft(draftKey), ...(experienceContext ? { context: experienceContext } : {}) });
  const auto = signal(localStorage.getItem(AUTO_KEY) !== "false");
  const busy = signal(false);
  const error = signal("");
  const status = signal("");
  const optionsOpen = signal(false);
  let focused = false;
  const configured = () => Boolean(useSettingsStore().aiApiKey.trim() && useSettingsStore().aiBaseURL.trim());

  const patch = (values: Partial<Draft>) => {
    const next = { ...draft(), ...values };
    draft.set(next);
    status.set("");
    localStorage.setItem(draftKey, JSON.stringify(next));
  };
  const setAuto = (value: boolean) => {
    auto.set(value);
    localStorage.setItem(AUTO_KEY, String(value));
  };
  const submit = async () => {
    if (busy() || !draft().body.trim()) return;
    busy.set(true);
    error.set("");
    try {
      const saved = await api.saveNote({ ...draft(), ...(experience ? { experienceId: experience.id, context: experienceContext! } : {}) });
      const next = { id: crypto.randomUUID(), body: "", context: draft().context, occurredOn: localDay() };
      draft.set(next);
      localStorage.setItem(draftKey, JSON.stringify(next));
      localStorage.setItem(CONTEXT_KEY, next.context);
      status.set("原话已保存在本机");
      if (auto() && configured()) void useWorkNotesStore.getState().analyze(saved);
      await props.onSaved?.(saved);
    } catch (cause) {
      error.set((cause as Error)?.message || String(cause));
    } finally {
      busy.set(false);
    }
  };
  keymap.bind({ "mod+enter": () => focused && void submit() });
  const body = (className: string, placeholder: string) => (
    <BaseInput
      testID="note-body"
      multiline
      accessibilityLabel="想留下的话"
      value={draft().body}
      disabled={busy()}
      placeholder={placeholder}
      onChange={({ value }) => patch({ body: value.slice(0, BODY_LIMIT) })}
      onFocus={() => (focused = true)}
      onBlur={() => (focused = false)}
      class={className}
    />
  );
  const dated = () => draft().occurredOn !== localDay();

  return (
    <If
      when={props.desktop}
      else={
        <View accessibilityLabel="随手记一段" class="rounded-lg border border-app-border bg-app-surface p-4">
          <Text class="text-sm font-medium text-app-text">今天有什么想留下的？</Text>
          {body(
            "mt-3 min-h-28 rounded-md border border-app-border bg-app-field px-3 py-2 text-xs leading-7 text-app-text placeholder:text-app-text-muted focus:outline-2 focus:outline-offset-1 focus:outline-app-accent disabled:opacity-50",
            "刚解决一个小问题，开会时冒出一个想法，或者今天真的有点累……想到哪儿说到哪儿。",
          )}
          <View class="mt-3 flex-row flex-wrap items-center justify-between gap-2">
            <Text class="text-xs text-app-text-muted">一句也可以。</Text>
            <Button testID="note-save" variant="primary" size="sm" icon={busy() ? "loaderCircle" : "arrowUp"} label="记下了（⌘/Ctrl + Enter）" disabled={busy() || !draft().body.trim()} onPress={() => void submit()}>
              记下了
            </Button>
          </View>
          <Disclosure
            class="mt-3"
            contentClass="mt-3 gap-3"
            title={`记录选项${experienceContext ? ` · ${experienceContext}` : draft().context ? ` · ${draft().context}` : ""}${dated() ? ` · ${draft().occurredOn}` : ""} · ${configured() && auto() ? "AI 顺手整理" : "仅本机记录"}`}
            open={optionsOpen()}
            onToggle={() => optionsOpen.update((value) => !value)}
          >
            <View class="flex-row gap-3">
              <If when={!experience}>
                <View class="min-w-0 flex-1 gap-1">
                  <Text class="text-xs text-app-text">哪段工作 / 实习（可空着）</Text>
                  <View class="flex-row items-center gap-1">
                    <Input class="min-w-0 flex-1" value={draft().context} disabled={busy()} placeholder="例如：鲸跃科技 · 产品实习" onChange={(context) => patch({ context: context.slice(0, CONTEXT_LIMIT) })} />
                    <If when={useWorkNotesStore().contexts.length > 0}>
                      <Menu trigger={<Button variant="ghost" size="icon-sm" icon="chevronDown" label="已有的经历" />} items={useWorkNotesStore().contexts.map((context) => ({ label: context, onSelect: () => patch({ context }) }))} />
                    </If>
                  </View>
                </View>
              </If>
              <View class="min-w-0 flex-1 gap-1">
                <Text class="text-xs text-app-text">记录日期（也可以补记）</Text>
                <DateField label="记录日期" value={draft().occurredOn} onChange={(occurredOn) => patch({ occurredOn: occurredOn || localDay(), datePinned: !!occurredOn })} />
              </View>
            </View>
            <View class="flex-row flex-wrap items-center gap-2">
              <Switch label="记下后，AI 顺手整理" checked={auto()} onChange={setAuto} />
              <Text class="text-[11px] text-app-text-muted">记下后，AI 顺手整理</Text>
              <Text class="text-[11px] text-app-text-muted">{configured() ? "发送这条和同经历最近3条给已配置的 AI，可随时关闭。" : "还没配置 AI，先安心记录。"}</Text>
              <If when={!configured()}>
                <TextAction
                  onPress={() => {
                    useUIStore.getState().setSettingsTab("ai");
                    useUIStore.getState().openModal("settings");
                  }}
                >
                  设置 AI
                </TextAction>
              </If>
            </View>
          </Disclosure>
          {status() ? <Text class="mt-2 text-xs text-app-text-muted">{status()}</Text> : null}
          {error() ? (
            <Text role="alert" class="mt-2 text-xs text-destructive">
              {error()}
            </Text>
          ) : null}
        </View>
      }
    >
      <View accessibilityLabel="随手记一段">
        {body("min-h-[68px] rounded-[13px] px-[3px] py-[7px] text-[13px] leading-[1.7] text-app-text placeholder:text-app-text-muted focus:outline-1 focus:outline-app-accent", "随便写两句…")}
        <View class="mt-[3px] flex-row items-center gap-[5px]">
          <Button variant="ghost" size="icon-xs" icon="slidersHorizontal" label="记录选项" class="rounded-full" onPress={() => optionsOpen.update((value) => !value)} />
          <Text class="text-[10px] text-app-text-muted">{dated() ? draft().occurredOn : configured() && auto() ? "AI 顺手整理" : "仅本机"}</Text>
          <Button testID="note-save" variant="primary" size="icon-sm" icon={busy() ? "loaderCircle" : "arrowUp"} label="记下，收起（⌘/Ctrl + Enter）" class="ml-auto rounded-full" disabled={busy() || !draft().body.trim()} onPress={() => void submit()} />
        </View>
        <If when={optionsOpen()}>
          <View class="mt-2.5 gap-[9px] border-t border-app-border px-0.5 pt-[11px] pb-px">
            {experienceContext ? <Text class="text-[11px] text-app-text-secondary">{experienceContext}</Text> : null}
            <View class="gap-1">
              <Text class="text-[11px] text-app-text">记录日期</Text>
              <DateField label="记录日期" value={draft().occurredOn} onChange={(occurredOn) => patch({ occurredOn: occurredOn || localDay(), datePinned: !!occurredOn })} />
            </View>
            <View class="flex-row items-center gap-[7px]">
              <Switch label="AI 顺手整理" checked={auto()} onChange={setAuto} />
              <Text class="text-[11px] text-app-text">AI 顺手整理</Text>
            </View>
            <Text class="text-[10px] leading-[1.6] text-app-text-muted">{configured() ? "开启后发送这条和同经历最近 3 条。" : "还没配置 AI，先安心记录。"}</Text>
            {props.desktopOptions}
          </View>
        </If>
        {status() ? <Text class="mt-1.5 text-[11px] text-app-text-muted">{status()}</Text> : null}
        {error() ? (
          <Text role="alert" class="mt-2 text-[11px] leading-[1.6] text-destructive">
            {error()}
          </Text>
        ) : null}
      </View>
    </If>
  );
}
