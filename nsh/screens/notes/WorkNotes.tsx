import { effect, Scroll, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { localStorage } from "../../lib/local-storage";
import { localDay } from "../../lib/work-notes";
import * as api from "../../lib/work-notes-api";
import { useWorkNotesStore } from "../../stores/work-notes-store";
import type { WorkExperience, WorkNote } from "../../types/work-notes";
import { Button } from "../../ui/Button";
import { Checkbox, Disclosure } from "../../ui/Controls";
import { DateField, Input, Select } from "../../ui/Field";
import { Icon } from "../../ui/Icon";
import { Reveal } from "../../ui/Motion";
import { PageTitle } from "../../ui/Page";
import { PAGE_SCROLLBAR } from "../../ui/Scrollbars";
import { NoteComposer } from "./NoteComposer";
import { NoteRecall } from "./NoteRecall";
import { ReminderSettings } from "./ReminderSettings";

type Kind = WorkExperience["kind"];
const ACTIVE_EXPERIENCE_KEY = "resumer_active_experience";
const UNASSIGNED = "__unassigned__";
const PAGE_SIZE = 100;
const NAME_LIMIT = 120;
const KIND_LABEL: Record<Kind, string> = { internship: "实习", work: "工作" };
const message = (cause: unknown) => String((cause as Error)?.message || cause);

/** 我的经历：工作/实习经历列表，以及每段经历里的随记。记录属于具体经历，旧片段需手动归组。 */
export function WorkNotes() {
  const experiences = signal<WorkExperience[]>([]);
  const selected = signal<string | null>(null);
  const creating = signal(false);
  const busy = signal(false);
  const error = signal("");
  const form = signal({ company: "", position: "", kind: "internship" as Kind, startedOn: localDay(), current: true });
  const legacy = signal<WorkNote[]>([]);
  const legacyOpen = signal(false);
  const chosen = signal<string[]>([]);
  const assignTo = signal("");

  effect(() => {
    useWorkNotesStore().revision;
    Promise.all([api.listExperiences(), api.listNotes("", null, 0, UNASSIGNED)]).then(
      ([items, old]) => {
        experiences.set(items);
        legacy.set(old);
      },
      (cause) => error.set(message(cause)),
    );
  });
  const experience = () => experiences().find((item) => item.id === selected());
  const run = async (work: () => Promise<void>) => {
    busy.set(true);
    error.set("");
    try {
      await work();
    } catch (cause) {
      error.set(message(cause));
    } finally {
      busy.set(false);
    }
  };
  const create = () =>
    run(async () => {
      const id = crypto.randomUUID();
      await api.saveExperience({ id, ...form(), company: form().company.trim(), position: form().position.trim() });
      selected.set(id);
      creating.set(false);
      form.update((value) => ({ ...value, company: "", position: "" }));
    });
  const group = () =>
    run(async () => {
      await api.assignNotes(chosen(), assignTo());
      chosen.set([]);
    });
  const open = (id: string) => {
    selected.set(id);
    localStorage.setItem(ACTIVE_EXPERIENCE_KEY, id);
  };
  const problem = () => error() || useWorkNotesStore().error;

  return (
    <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 flex-1">
      <Reveal testID="work-notes" class="mx-auto w-full max-w-[1120px] gap-12 px-8 pt-[30px] pb-9">
        <View class="flex-row flex-wrap items-start justify-between gap-3">
          <View class="min-w-0 flex-1">
            <If when={experience()}>
              <Button variant="ghost" size="xs" icon="arrowLeft" class="mb-3 self-start" onPress={() => selected.set(null)}>
                我的经历
              </Button>
            </If>
            <PageTitle>{experience()?.company ?? "我的经历"}</PageTitle>
            <Text class="mt-2 text-sm text-app-text-muted">
              {experience() ? `${experience()!.position} · ${KIND_LABEL[experience()!.kind]} · ${experience()!.startedOn} 开始` : "从正在做的工作开始，把值得留下的细节放回这段经历。"}
            </Text>
          </View>
          <If
            when={experience()}
            else={
              <Button testID="experience-create" variant="primary" size="sm" icon="plus" onPress={() => creating.update((value) => !value)}>
                开始一段经历
              </Button>
            }
          >
            <View class="flex-row items-center gap-2">
              <Button variant="ghost" size="xs" disabled={busy()} onPress={() => void run(() => api.saveExperience({ ...experience()!, current: !experience()!.current }))}>
                {experience()!.current ? "标为已结束" : "继续这段经历"}
              </Button>
              <ReminderSettings />
            </View>
          </If>
        </View>
        <If when={problem()}>
          <Text role="alert" class="text-xs text-destructive">
            {problem()}
          </Text>
        </If>
        <If when={creating()}>
          <View class="gap-4 rounded-xl border border-app-border bg-app-surface p-5">
            <Text class="text-sm font-medium text-app-text">开始一段工作或实习</Text>
            <View class="grid grid-cols-2 gap-3">
              <View>
                <Text class="text-xs text-app-text">公司</Text>
                <Input testID="experience-company" label="公司" value={form().company} placeholder="你在哪里工作？" onChange={(company) => form.update((value) => ({ ...value, company: company.slice(0, NAME_LIMIT) }))} />
              </View>
              <View>
                <Text class="text-xs text-app-text">职位</Text>
                <Input testID="experience-position" label="职位" value={form().position} placeholder="例如：产品实习生" onChange={(position) => form.update((value) => ({ ...value, position: position.slice(0, NAME_LIMIT) }))} />
              </View>
              <View>
                <Text class="text-xs text-app-text">类型</Text>
                <Select label="类型" value={form().kind} options={(Object.keys(KIND_LABEL) as Kind[]).map((value) => ({ value, label: KIND_LABEL[value] }))} onChange={(kind) => form.update((value) => ({ ...value, kind }))} />
              </View>
              <View>
                <Text class="text-xs text-app-text">开始日期</Text>
                <DateField label="开始日期" value={form().startedOn} onChange={(startedOn) => form.update((value) => ({ ...value, startedOn: startedOn && startedOn <= localDay() ? startedOn : localDay() }))} />
              </View>
            </View>
            <Checkbox class="mt-1" checked={form().current} onChange={(current) => form.update((value) => ({ ...value, current }))}>
              目前还在这段经历中
            </Checkbox>
            <View class="flex-row gap-2">
              <Button testID="experience-save" variant="primary" size="sm" disabled={busy() || !form().company.trim() || !form().position.trim()} onPress={() => void create()}>
                开始记录
              </Button>
              <Button variant="ghost" size="sm" onPress={() => creating.set(false)}>
                先放下
              </Button>
            </View>
          </View>
        </If>
        <If
          when={experience()}
          else={
            <>
              <If
                when={experiences().length > 0 || creating()}
                else={
                  <View class="items-center rounded-xl border border-app-border bg-app-surface px-6 py-10">
                    <Icon name="briefcaseBusiness" size={24} color="app-text-muted" />
                    <Text class="mt-3 text-base font-medium text-app-text">正在开始一段新的经历？</Text>
                    <Text class="mt-2 max-w-sm text-center text-sm leading-6 text-app-text-muted">先留下公司和职位。之后随口记的事，就会自然归到这里；准备下一次机会时再一起回顾。</Text>
                    <Button size="sm" class="mt-5" onPress={() => creating.set(true)}>
                      添加我的第一段经历
                    </Button>
                  </View>
                }
              >
                <View class="grid grid-cols-2 gap-3">
                  <Each of={experiences()} key={(item) => item.id}>
                    {(item) => (
                      <BaseButton
                        testID={`experience-${item().id}`}
                        onPress={() => open(item().id)}
                        class="flex-row items-center justify-between gap-3 rounded-xl border border-app-border bg-app-surface p-5 transition-colors hover:bg-app-control focus:outline-2 focus:outline-offset-2 focus:outline-app-accent"
                      >
                        <View class="min-w-0 flex-1">
                          <Text class="text-sm font-medium text-app-text">{item().company}</Text>
                          <Text class="mt-1 text-xs text-app-text-muted">{`${item().position} · ${KIND_LABEL[item().kind]}`}</Text>
                          <Text class="mt-3 text-xs text-app-text-muted">{`${item().current ? "进行中" : "已结束"} · ${item().noteCount} 个片段`}</Text>
                        </View>
                        <Icon name="arrowRight" size={16} color="app-text-muted" />
                      </BaseButton>
                    )}
                  </Each>
                </View>
              </If>
              <If when={legacy().length > 0}>
                <Disclosure class="rounded-xl border border-app-border p-4" title={`之前留下的片段 · 待归组（本页 ${legacy().length} 条）`} open={legacyOpen()} onToggle={() => legacyOpen.update((value) => !value)}>
                  <Text class="text-xs text-app-text-muted">旧原话完整保留。请确认属于哪段经历，再手动归组。</Text>
                  <Scroll class="max-h-64">
                    <View class="gap-2">
                      <Each of={legacy()} key={(note) => note.id}>
                        {(note) => (
                          <View class="flex-row items-start gap-2 rounded-lg border border-app-border p-3">
                            <Checkbox
                              checked={chosen().includes(note().id)}
                              label={`归组：${note().body.slice(0, 30)}`}
                              onChange={(checked) => chosen.update((old) => (checked ? [...old, note().id] : old.filter((id) => id !== note().id)))}
                            />
                            <View class="min-w-0 flex-1">
                              <Text class="text-xs text-app-text-muted">{`${note().context || "未标注经历"} · ${note().occurredOn}`}</Text>
                              <Text class="text-xs leading-6 text-app-text">{note().body}</Text>
                            </View>
                          </View>
                        )}
                      </Each>
                    </View>
                  </Scroll>
                  <If when={legacy().length % PAGE_SIZE === 0}>
                    <Button size="xs" variant="ghost" class="self-start" disabled={busy()} onPress={() => void run(async () => legacy.set([...legacy(), ...(await api.listNotes("", null, legacy().length, UNASSIGNED))]))}>
                      加载更早片段
                    </Button>
                  </If>
                  <If when={experiences().length > 0}>
                    <View class="flex-row flex-wrap items-center gap-2">
                      <Select
                        class="w-64"
                        label="将旧片段归入经历"
                        value={assignTo()}
                        options={[{ value: "", label: "选择所属经历" }, ...experiences().map((item) => ({ value: item.id, label: `${item.company} · ${item.position}` }))]}
                        onChange={assignTo.set}
                      />
                      <Button size="sm" disabled={busy() || chosen().length === 0 || !assignTo()} onPress={() => void group()}>
                        确认归入这段经历
                      </Button>
                    </View>
                  </If>
                </Disclosure>
              </If>
            </>
          }
        >
          <Each of={[selected()!]}>
            {(id) => (
              <>
                <NoteComposer experience={experience()!} />
                <NoteRecall experienceId={id()} slot={`career:${id()}`} />
              </>
            )}
          </Each>
        </If>
      </Reveal>
    </Scroll>
  );
}
