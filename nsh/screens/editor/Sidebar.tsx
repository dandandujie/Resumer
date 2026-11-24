import { Scroll, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import { SECTION_TYPES, type SectionType } from "../../lib/constants";
import { generateId } from "../../lib/utils";
import { useEditorStore } from "../../stores/editor-store";
import { useResumeStore } from "../../stores/resume-store";
import type { ResumeSection } from "../../types/resume";
import { Button } from "../../ui/Button";
import { Input } from "../../ui/Field";
import { Icon, type IconName } from "../../ui/Icon";
import { PANE_SCROLLBAR } from "../../ui/Scrollbars";
import { Sortable } from "../../ui/Sortable";
import { Grip } from "./fields/Lists";

const SECTION_ICONS: Record<string, IconName> = {
  personal_info: "user",
  summary: "fileText",
  work_experience: "briefcase",
  education: "graduationCap",
  skills: "wrench",
  projects: "folderKanban",
  certifications: "award",
  languages: "languages",
  github: "github",
  qr_codes: "qrCode",
  custom: "layoutList",
};
/** 模块类型在文案里的键名。 */
const SECTION_LABEL_KEYS: Record<SectionType, string> = {
  personal_info: "personalInfo",
  summary: "summary",
  work_experience: "workExperience",
  education: "education",
  skills: "skills",
  projects: "projects",
  certifications: "certifications",
  languages: "languages",
  github: "github",
  qr_codes: "qrCodes",
  custom: "custom",
};
const iconOf = (type: string) => SECTION_ICONS[type] ?? "layoutList";
const labelOf = (type: SectionType) => t(`editor.sections.${SECTION_LABEL_KEYS[type]}`);
const ts = (key: string, values?: Record<string, unknown>) => t(`editor.sidebar.${key}`, values);

function emptyContent(type: SectionType) {
  if (type === "personal_info") return { fullName: "", jobTitle: "", email: "", phone: "", location: "" };
  if (type === "summary") return { text: "" };
  if (type === "skills") return { categories: [] };
  return { items: [] };
}

/** 左栏：模块列表（选择、拖动排序）、可添加的模块，以及当前模块的上移/下移/重命名/删除。 */
export function Sidebar(props: {
  sections: ResumeSection[];
  onAddSection: (section: ResumeSection) => void;
  onReorderSections: (sections: ResumeSection[]) => void;
  onRemoveSection: (sectionId: string) => void;
}) {
  const renaming = signal(false);
  const renameValue = signal("");
  const selectedId = () => useEditorStore().selectedSectionId || props.sections[0]?.id;
  const selected = () => props.sections.find((section) => section.id === selectedId());
  const selectedIndex = () => props.sections.findIndex((section) => section.id === selectedId());
  const fixed = () => !selected() || selected()!.type === "personal_info";

  const select = (id: string) => {
    renaming.set(false);
    useEditorStore.getState().selectSection(id);
    useEditorStore.setState({ showThemeEditor: false, rightPaneTab: "edit" });
  };
  const reorder = (from: number, to: number) => {
    // 个人信息固定在首位：它不能移动，别的模块也不能移到它的位置。
    if (props.sections[from]?.type === "personal_info" || props.sections[to]?.type === "personal_info") return;
    const next = [...props.sections];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    props.onReorderSections(next.map((section, sortOrder) => ({ ...section, sortOrder })));
  };
  const moveSelected = (delta: number) => {
    const index = selectedIndex() + delta;
    if (!fixed() && index >= 0 && index < props.sections.length) reorder(selectedIndex(), index);
  };
  const available = () => SECTION_TYPES.filter((type) => type === "custom" || !props.sections.some((section) => section.type === type));
  const add = (type: SectionType) => {
    props.onAddSection({
      id: generateId(),
      resumeId: "",
      type,
      title: labelOf(type),
      sortOrder: props.sections.length,
      visible: true,
      content: emptyContent(type) as ResumeSection["content"],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    useEditorStore.setState({ showThemeEditor: false, rightPaneTab: "edit" });
  };
  const commitRename = () => {
    if (renameValue().trim()) useResumeStore.getState().updateSectionTitle(selected()!.id, renameValue().trim());
    renaming.set(false);
  };

  return (
    <View class="w-48 shrink-0 border-r border-app-border bg-app-sidebar">
      <View class="p-3">
        <Text class="text-xs font-semibold tracking-[2px] text-app-text-muted uppercase">{ts("sections")}</Text>
        <Text class="mt-1 text-[10px] leading-5 text-app-text-muted">{ts("hint")}</Text>
      </View>
      <Scroll scrollbar={PANE_SCROLLBAR} class="min-h-0 flex-1">
        <Sortable items={props.sections} itemKey={(section) => section.id} class="gap-1 px-2" onMove={reorder}>
          {(section, _, handle) => (
            <View class={`flex-row items-center gap-1 rounded-md px-1 ${selectedId() === section().id ? "bg-app-selection" : "hover:bg-app-hover/60"}`}>
              <If when={section().type !== "personal_info"} else={<View class="w-6 shrink-0" />}>
                <Grip handle={handle} label={ts("drag", { title: section().title })} class="size-6 shrink-0 p-0" />
              </If>
              <BaseButton selected={selectedId() === section().id} onPress={() => select(section().id)} class="min-w-0 flex-1 flex-row items-center gap-2 py-2">
                <Icon name={iconOf(section().type)} size={14} color={selectedId() === section().id ? "app-accent" : "app-text-muted"} />
                <Text class="min-w-0 flex-1 truncate text-xs text-app-text">{section().title}</Text>
              </BaseButton>
            </View>
          )}
        </Sortable>
        <If when={available().length > 0}>
          <View class="my-3 h-px bg-app-border" />
          <View class="px-2 pb-4">
            <View class="mb-2 px-2"><Text class="text-xs text-app-text-muted">{ts("addSection")}</Text></View>
            <Each of={available()}>
              {(type) => (
                <BaseButton onPress={() => add(type())} class="flex-row items-center gap-2 rounded-md px-2 py-1.5 transition-colors duration-150 hover:bg-app-hover">
                  <Icon name="plus" size={12} color="app-text-muted" />
                  <Icon name={iconOf(type())} size={16} color="app-text-muted" />
                  <Text class="min-w-0 flex-1 truncate text-sm text-app-text-muted">{labelOf(type())}</Text>
                </BaseButton>
              )}
            </Each>
          </View>
        </If>
      </Scroll>
      <If when={selected()}>
        <View class="shrink-0 gap-2 border-t border-app-border p-3">
          <Text class="truncate text-[10px] text-app-text-muted">{selected()!.title}</Text>
          <If when={!fixed()} else={<Text class="text-[11px] leading-5 text-app-text-muted">个人信息固定在首位，无需调整顺序。</Text>}>
            <If
              when={renaming()}
              else={
                <View class="grid grid-cols-2 gap-1">
                  <Button variant="ghost" size="xs" icon="arrowUp" label={ts("moveUp", { title: selected()!.title })} disabled={selectedIndex() < 1 || props.sections[selectedIndex() - 1]?.type === "personal_info"} onPress={() => moveSelected(-1)}>
                    上移
                  </Button>
                  <Button variant="ghost" size="xs" icon="arrowDown" label={ts("moveDown", { title: selected()!.title })} disabled={selectedIndex() === props.sections.length - 1} onPress={() => moveSelected(1)}>
                    下移
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    icon="pencil"
                    onPress={() => {
                      renameValue.set(selected()!.title);
                      renaming.set(true);
                    }}
                  >
                    重命名
                  </Button>
                  <Button variant="ghost" size="xs" icon="trash2" label={ts("remove", { title: selected()!.title })} onPress={() => props.onRemoveSection(selected()!.id)}>
                    {ts("removeLabel")}
                  </Button>
                </View>
              }
            >
              <View class="gap-2">
                <Input autoFocus selectAll label={ts("rename")} value={renameValue()} onChange={renameValue.set} onSubmit={commitRename} />
                <View class="flex-row gap-1">
                  <Button variant="ghost" size="xs" onPress={() => renaming.set(false)}>
                    取消
                  </Button>
                  <Button size="xs" onPress={commitRename}>
                    保存
                  </Button>
                </View>
              </View>
            </If>
          </If>
        </View>
      </If>
    </View>
  );
}
