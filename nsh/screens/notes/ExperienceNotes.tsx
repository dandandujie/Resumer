import { Scroll, signal, Text, View } from "nsh";
import { appendNoteMaterial } from "../../lib/work-notes";
import * as noteApi from "../../lib/work-notes-api";
import { useEditorStore } from "../../stores/editor-store";
import { useResumeStore } from "../../stores/resume-store";
import { useUIStore } from "../../stores/ui-store";
import type { WorkExperienceItem } from "../../types/resume";
import type { WorkExperience } from "../../types/work-notes";
import { Button } from "../../ui/Button";
import { Select } from "../../ui/Field";
import { Dialog } from "../../ui/Overlay";
import { toast } from "../../ui/Toast";
import { NoteRecall } from "./NoteRecall";

function ExperienceRecall(props: { resumeId: string; sectionId: string; before: WorkExperienceItem }) {
  const experiences = signal<WorkExperience[]>([]);
  const experienceId = signal("");
  const loadError = signal("");
  noteApi.listExperiences().then(experiences.set, (cause) => loadError.set(String((cause as Error)?.message || cause)));
  const apply = (routine: string[], events: string[]) => {
    const state = useResumeStore.getState();
    if (state.currentResume?.id !== props.resumeId) throw Error("已切换简历，请重新打开素材");
    const content = appendNoteMaterial(state.sections, props.sectionId, props.before, routine, events);
    useEditorStore.getState().pushSnapshot(state.sections);
    state.updateSection(props.sectionId, content);
    toast.success("已补入简历草稿，可撤销；核对后记得保存");
  };
  return (
    <Scroll class="min-h-0 shrink">
      <View class="gap-4">
        {loadError() ? (
          <Text role="alert" class="text-xs text-destructive">
            {loadError()}
          </Text>
        ) : null}
        <View class="gap-2">
          <Text class="text-xs text-app-text">从哪段已记录的经历里找？</Text>
          <Select
            label="选择素材来源经历"
            value={experienceId()}
            options={[{ value: "", label: "请核对后选择经历" }, ...experiences().map((item) => ({ value: item.id, label: `${item.company} · ${item.position} · ${item.startedOn}` }))]}
            onChange={experienceId.set}
          />
        </View>
        <If when={experiences().length === 0}>
          <Text class="text-xs text-app-text-muted">还没有已归组的工作片段。可以先在“我的经历”开始记录。</Text>
        </If>
        <If when={experienceId()}>
          <Each of={[experienceId()]}>
            {(id) => (
              <NoteRecall
                experienceId={id()}
                targetLabel={[props.before.company, props.before.position].filter(Boolean).join(" · ") || "当前工作经历"}
                slot={`experience:${props.resumeId}:${props.sectionId}:${props.before.id}:${id()}`}
                onApply={apply}
              />
            )}
          </Each>
        </If>
      </View>
    </Scroll>
  );
}

/** 工作经历条目上的“从随记补充”：对照原话挑选素材，审阅后补入这段经历。 */
export function ExperienceNotes(props: { sectionId: string; item: WorkExperienceItem }) {
  // 打开时记下条目当时的内容：采纳时据此判断这期间有没有被改过。
  const before = signal<WorkExperienceItem | null>(null);
  const resumeId = () => useResumeStore().currentResume?.id;
  return (
    <>
      <Button testID="notes-material" variant="outline" size="xs" icon="notebookPen" class="self-start" onPress={() => before.set(JSON.parse(JSON.stringify(props.item)))}>
        从随记补充
      </Button>
      <Dialog
        open={!!before() && useUIStore().activeModal !== "settings"}
        width={768}
        title="从工作随记里找素材"
        description={`补充到 ${props.item.company || "这段经历"} · ${props.item.position || "工作经历"}。先对照原话，再选择想讲的部分。`}
        closeLabel="关闭"
        onClose={() => before.set(null)}
      >
        <If when={before() && resumeId()}>
          <Each of={[`${resumeId()}:${props.sectionId}:${props.item.id}`]}>{() => <ExperienceRecall resumeId={resumeId()!} sectionId={props.sectionId} before={before()!} />}</Each>
        </If>
      </Dialog>
    </>
  );
}
