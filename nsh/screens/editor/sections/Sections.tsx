import { cleanup, Image, type JSX, Picker, signal, Text, View, type ViewRef } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import * as api from "../../../lib/api";
import { extractUrlsFromResume, isValidQrUrl } from "../../../lib/paper/links";
import { ExperienceNotes } from "../../notes/ExperienceNotes";
import { plainText } from "../../../lib/resume-text";
import { generateId } from "../../../lib/utils";
import { useResumeStore } from "../../../stores/resume-store";
import type {
  CertificationItem,
  CustomItem,
  EducationItem,
  GitHubRepoItem,
  LanguageItem,
  PersonalInfoContent,
  ProjectItem,
  QrCodeItem,
  ResumeSection,
  SkillCategory,
  WorkExperienceItem,
} from "../../../types/resume";
import { Button, TextAction } from "../../../ui/Button";
import { Input } from "../../../ui/Field";
import { Icon, type IconName } from "../../../ui/Icon";
import { FEEDBACK } from "../../../ui/Motion";
import { Sortable } from "../../../ui/Sortable";
import { toast } from "../../../ui/Toast";
import { EditableDate, EditableRichText, EditableSelect, EditableText, FieldRow } from "../fields/Fields";
import { ItemActions } from "../fields/ItemCard";
import { EditableList, Grip, TagListInput } from "../fields/Lists";
import { RichTextInput } from "../fields/RichTextInput";
import { FieldScopeContext } from "../fields/scope";
import { ItemsSection, moveItem } from "./ItemsSection";

/** 个人信息里的字段分组：带边线的卡片，标题行右侧的箭头指示展开状态。 */
function FieldGroup(props: { title: string; open: boolean; children?: JSX.Element; onToggle: () => void }) {
  return (
    <View class="rounded-lg border border-app-border bg-app-surface">
      <BaseButton accessibilityLabel={props.title} onPress={props.onToggle} class="flex-row items-center justify-between px-3 py-2 focus:outline-2 focus:outline-app-accent">
        <Text class="text-xs font-semibold text-app-text-secondary">{props.title}</Text>
        <View style={{ transform: [{ rotate: props.open ? "180deg" : "0deg" }] }}>
          <Icon name="chevronDown" size={14} color="app-text-secondary" />
        </View>
      </BaseButton>
      <If when={props.open}>
        <View class="gap-3 border-t border-app-border p-3">{props.children}</View>
      </If>
    </View>
  );
}

/** 头像保存为不超过这个边长的 JPEG。 */
const AVATAR_MAX_SIZE = 200;
const AVATAR_SHAPES: { value: "circle" | "oneInch"; icon: IconName; label: string }[] = [
  { value: "circle", icon: "circle", label: "themeEditor.avatarCircle" },
  { value: "oneInch", icon: "rectangleVertical", label: "themeEditor.avatarOneInch" },
];
const AVATAR_QUALITY = 0.85;
const GITHUB_REPO_RE = /github\.com\/[^/]+\/[^/]+/;
/** 仓库地址停止输入多久后读取仓库信息。 */
const REPO_FETCH_DELAY_MS = 600;

export interface SectionProps {
  section: ResumeSection;
  onUpdate: (content: any) => void;
  /** 活动条目变化时，把对应卡片滚到可见处。 */
  onReveal?: (node: ViewRef) => void;
}

const tf = (key: string) => t(`editor.fields.${key}`);
const options = (key: string) => tf(key).split(",");

function PersonalInfoSection(props: SectionProps) {
  const content = () => props.section.content as PersonalInfoContent;
  const text = (key: keyof PersonalInfoContent) => (content()[key] as string | undefined) || "";
  const field = (key: keyof PersonalInfoContent, label = tf(key)) => (
    <EditableText field={key} label={label} value={text(key)} onChange={(value) => props.onUpdate({ [key]: value })} />
  );
  const select = (key: keyof PersonalInfoContent) => (
    <EditableSelect field={key} label={tf(key)} value={text(key)} options={options(`${key}Options`)} onChange={(value) => props.onUpdate({ [key]: value })} />
  );
  const links = () => content().customLinks ?? [];
  const setLink = (index: number, data: Partial<{ label: string; url: string }>) =>
    props.onUpdate({ customLinks: links().map((item, i) => (i === index ? { ...item, ...data } : item)) });
  const avatarStyle = () => useResumeStore().currentResume?.themeConfig?.avatarStyle || "oneInch";
  const pickAvatar = async () => {
    try {
      const [picked] = await Picker.pickImages({ maxDimension: AVATAR_MAX_SIZE, quality: AVATAR_QUALITY });
      if (!picked) return;
      const base64 = Buffer.from(await picked.file.arrayBuffer()).toString("base64");
      props.onUpdate({ avatar: `data:${picked.file.type};base64,${base64}` });
    } catch (error) {
      toast.error(String(error));
    }
  };
  const open = signal({
    basic: true,
    contact: true,
    links: Boolean(content().github || content().linkedin || links().length),
    // 社招简历通常不填这些；已有值时默认展开，避免用户找不到自己填过的内容
    extra: Boolean(content().age || content().gender || content().politicalStatus || content().ethnicity || content().hometown || content().maritalStatus),
  });
  const toggle = (key: keyof ReturnType<typeof open>) => () => open.update((state) => ({ ...state, [key]: !state[key] }));

  return (
    <View class="gap-3">
      <View class="flex-row items-center gap-3">
        <BaseButton
          accessibilityLabel="Avatar"
          onPress={() => void pickAvatar()}
          class="size-20 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-dashed border-app-border bg-app-surface-muted hover:border-app-text/30 hover:bg-app-hover"
        >
          <If when={content().avatar} else={<Icon name="camera" size={24} color="app-text-muted" />}>
            <Image src={content().avatar!} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          </If>
        </BaseButton>
        <View class="gap-2">
          <View class="flex-row self-start rounded-lg bg-app-hover p-0.5">
            <Each of={AVATAR_SHAPES} key={(shape) => shape.value}>
              {(shape) => (
                <BaseButton
                  selected={avatarStyle() === shape().value}
                  onPress={() => useResumeStore.getState().updateThemeConfig({ avatarStyle: shape().value })}
                  class={`flex-row items-center gap-1.5 rounded-md px-2.5 py-1 selected:bg-app-surface selected:shadow-sm focus:outline-2 focus:outline-app-accent ${FEEDBACK}`}
                >
                  <Icon name={shape().icon} size={12} color={avatarStyle() === shape().value ? "app-text" : "app-text-muted"} />
                  <Text class={`text-xs ${avatarStyle() === shape().value ? "font-medium text-app-text" : "text-app-text-muted"}`}>{t(shape().label)}</Text>
                </BaseButton>
              )}
            </Each>
          </View>
          <If when={content().avatar}>
            <TextAction icon="x" onPress={() => props.onUpdate({ avatar: "" })}>
              {tf("clear")}
            </TextAction>
          </If>
        </View>
      </View>

      <FieldGroup title={tf("groupBasic")} open={open().basic} onToggle={toggle("basic")}>
        <FieldRow>
          {field("fullName")}
          {field("jobTitle")}
        </FieldRow>
        <FieldRow>
          {field("yearsOfExperience")}
          {select("educationLevel")}
        </FieldRow>
      </FieldGroup>
      <FieldGroup title={tf("groupContact")} open={open().contact} onToggle={toggle("contact")}>
        <FieldRow>
          {field("email")}
          {field("phone")}
        </FieldRow>
        <FieldRow>
          {field("wechat")}
          {field("location")}
        </FieldRow>
        {field("website")}
      </FieldGroup>
      <FieldGroup title={tf("customLinks")} open={open().links} onToggle={toggle("links")}>
        {field("github", tf("githubProfile"))}
        {field("linkedin")}
        <Each of={links()} key="index">
          {(link, index) => (
            <View class="gap-2 border-t border-app-border pt-2">
              <EditableText field={`customLinks.${index()}.label`} label={tf("linkLabel")} value={link().label} onChange={(label) => setLink(index(), { label })} />
              <EditableText field={`customLinks.${index()}.url`} label={tf("linkUrl")} value={link().url} onChange={(url) => setLink(index(), { url })} />
              <TextAction onPress={() => props.onUpdate({ customLinks: links().filter((_, i) => i !== index()) })}>{tf("removeLink")}</TextAction>
            </View>
          )}
        </Each>
        <TextAction icon="plus" onPress={() => props.onUpdate({ customLinks: [...links(), { label: "", url: "" }] })}>
          {tf("addLink")}
        </TextAction>
      </FieldGroup>
      <FieldGroup title={tf("groupExtra")} open={open().extra} onToggle={toggle("extra")}>
        <FieldRow>
          {field("age")}
          {select("gender")}
        </FieldRow>
        <FieldRow>
          {select("politicalStatus")}
          {select("ethnicity")}
        </FieldRow>
        <FieldRow>
          {field("hometown")}
          {select("maritalStatus")}
        </FieldRow>
      </FieldGroup>
    </View>
  );
}

function SummarySection(props: SectionProps) {
  return (
    <EditableRichText
      field="text"
      label={tf("description")}
      value={(props.section.content as { text: string }).text}
      onChange={(text) => props.onUpdate({ text })}
      aiContext={{ sectionId: props.section.id, sectionTitle: props.section.title }}
    />
  );
}

function WorkExperienceSection(props: SectionProps) {
  const label = (item: WorkExperienceItem) => [item.company, item.position].filter(Boolean).join(" · ");
  const aiContext = (item: WorkExperienceItem) => ({ sectionId: props.section.id, itemId: item.id, sectionTitle: props.section.title, item: label(item) });
  return (
    <ItemsSection<WorkExperienceItem>
      sectionId={props.section.id}
      items={(props.section.content as { items: WorkExperienceItem[] }).items}
      create={() => ({ id: generateId(), company: "", position: "", location: "", startDate: "", endDate: null, current: false, description: "", technologies: [], highlights: [] })}
      title={label}
      subtitle={(item) => [item.location, item.startDate].filter(Boolean).join(" · ")}
      onChange={(items) => props.onUpdate({ items })}
      onReveal={props.onReveal}
    >
      {(item, update) => (
        <>
          <FieldRow>
            <EditableText field="company" label={tf("company")} value={item().company} onChange={(company) => update({ company })} />
            <EditableText
              field="location"
              label={tf("workLocation")}
              placeholder={tf("workLocationPlaceholder")}
              value={item().location || ""}
              onChange={(location) => update({ location })}
            />
          </FieldRow>
          <EditableText field="position" label={tf("position")} value={item().position} onChange={(position) => update({ position })} />
          <FieldRow>
            <EditableDate field="startDate" label={tf("startDate")} value={item().startDate} onChange={(startDate) => update({ startDate })} />
            <EditableDate
              field="endDate"
              label={tf("endDate")}
              value={item().endDate || ""}
              current={item().current}
              allowCurrent
              onCurrentChange={(current) => update({ current, endDate: current ? null : item().endDate })}
              onChange={(endDate) => update({ endDate: endDate || null, current: false })}
            />
          </FieldRow>
          <ExperienceNotes sectionId={props.section.id} item={item()} />
          <EditableRichText field="description" label={tf("description")} value={item().description} onChange={(description) => update({ description })} aiContext={aiContext(item())} />
          <TagListInput field="technologies" label={tf("technologies")} items={item().technologies || []} onChange={(technologies) => update({ technologies })} />
          <EditableList field="highlights" label={tf("highlights")} items={item().highlights} onChange={(highlights) => update({ highlights })} aiContext={aiContext(item())} />
        </>
      )}
    </ItemsSection>
  );
}

function EducationSection(props: SectionProps) {
  return (
    <ItemsSection<EducationItem>
      sectionId={props.section.id}
      items={(props.section.content as { items: EducationItem[] }).items}
      create={() => ({ id: generateId(), institution: "", degree: "", field: "", startDate: "", endDate: "", highlights: [] })}
      title={(item) => item.institution}
      subtitle={(item) => [item.degree, item.field].filter(Boolean).join(" · ")}
      onChange={(items) => props.onUpdate({ items })}
      onReveal={props.onReveal}
    >
      {(item, update) => (
        <>
          <FieldRow>
            <EditableText field="institution" label={tf("institution")} value={item().institution} onChange={(institution) => update({ institution })} />
            <EditableText field="degree" label={tf("degree")} value={item().degree} onChange={(degree) => update({ degree })} />
          </FieldRow>
          <FieldRow>
            <EditableText field="field" label={tf("field")} value={item().field} onChange={(field) => update({ field })} />
            <EditableText field="gpa" label={tf("gpa")} value={item().gpa || ""} onChange={(gpa) => update({ gpa })} />
          </FieldRow>
          <FieldRow>
            <EditableDate field="startDate" label={tf("startDate")} value={item().startDate} onChange={(startDate) => update({ startDate })} />
            <EditableDate field="endDate" label={tf("endDate")} value={item().endDate} onChange={(endDate) => update({ endDate })} />
          </FieldRow>
          <EditableList
            field="highlights"
            label={tf("highlights")}
            items={item().highlights}
            onChange={(highlights) => update({ highlights })}
            aiContext={{ sectionId: props.section.id, sectionTitle: props.section.title, itemId: item().id, item: item().institution }}
          />
        </>
      )}
    </ItemsSection>
  );
}

function SkillsSection(props: SectionProps) {
  const categories = () => (props.section.content as { categories: SkillCategory[] }).categories || [];
  const change = (next: SkillCategory[]) => props.onUpdate({ categories: next });
  const create = (): SkillCategory => ({ id: generateId(), name: "", skills: [] });
  const insertAt = (index: number) => change([...categories().slice(0, index), create(), ...categories().slice(index)]);
  const update = (index: number, data: Partial<SkillCategory>) => change(categories().map((cat, i) => (i === index ? { ...cat, ...data } : cat)));
  return (
    <View class="gap-4">
      <Sortable items={categories()} itemKey={(cat) => cat.id} class="gap-4" onMove={(from, to) => change(moveItem(categories(), from, to))}>
        {(cat, index, handle) => (
          <FieldScopeContext.Provider value={{ sectionId: props.section.id, itemId: cat().id }}>
            <View class="flex-row items-start gap-1" classList={{ "border-t border-app-border pt-4": index() > 0 }}>
              <Grip handle={handle} label={t("editor.items.drag")} class="mt-1" />
              <View class="min-w-0 flex-1 gap-3">
                <View class="flex-row items-end justify-between gap-2">
                  <View class="min-w-0 flex-1">
                    <EditableText field="name" label={tf("skillCategory")} value={cat().name} onChange={(name) => update(index(), { name })} />
                  </View>
                  <ItemActions
                    index={index()}
                    count={categories().length}
                    onMove={(to) => change(moveItem(categories(), index(), to))}
                    onInsert={() => insertAt(index())}
                    onRemove={() => change(categories().filter((_, i) => i !== index()))}
                  />
                </View>
                <TagListInput field="skills" label={tf("technologies")} items={cat().skills} onChange={(skills) => update(index(), { skills })} />
              </View>
            </View>
          </FieldScopeContext.Provider>
        )}
      </Sortable>
      <Button variant="outline" size="sm" icon="plus" class="w-full" onPress={() => insertAt(categories().length)}>
        {tf("addItem")}
      </Button>
    </View>
  );
}

function ProjectsSection(props: SectionProps) {
  const aiContext = (item: ProjectItem) => ({ sectionId: props.section.id, sectionTitle: props.section.title, itemId: item.id, item: item.name });
  return (
    <ItemsSection<ProjectItem>
      sectionId={props.section.id}
      items={(props.section.content as { items: ProjectItem[] }).items}
      create={() => ({ id: generateId(), name: "", description: "", technologies: [], highlights: [] })}
      title={(item) => item.name}
      subtitle={(item) => item.startDate}
      onChange={(items) => props.onUpdate({ items })}
      onReveal={props.onReveal}
    >
      {(item, update) => (
        <>
          <FieldRow>
            <EditableText field="name" label={tf("projectName")} value={item().name} onChange={(name) => update({ name })} />
            <EditableText field="url" label={tf("website")} value={item().url || ""} onChange={(url) => update({ url })} />
          </FieldRow>
          <FieldRow>
            <EditableDate field="startDate" label={tf("startDate")} value={item().startDate || ""} onChange={(startDate) => update({ startDate })} />
            <EditableDate field="endDate" label={tf("endDate")} value={item().endDate || ""} onChange={(endDate) => update({ endDate })} />
          </FieldRow>
          <EditableRichText field="description" label={tf("description")} value={item().description} onChange={(description) => update({ description })} aiContext={aiContext(item())} />
          <TagListInput field="technologies" label={tf("technologies")} items={item().technologies} onChange={(technologies) => update({ technologies })} />
          <EditableList field="highlights" label={tf("highlights")} items={item().highlights} onChange={(highlights) => update({ highlights })} aiContext={aiContext(item())} />
        </>
      )}
    </ItemsSection>
  );
}

function CertificationsSection(props: SectionProps) {
  return (
    <ItemsSection<CertificationItem>
      sectionId={props.section.id}
      items={(props.section.content as { items: CertificationItem[] }).items}
      create={() => ({ id: generateId(), name: "", issuer: "", date: "" })}
      title={(item) => item.name}
      subtitle={(item) => item.issuer}
      onChange={(items) => props.onUpdate({ items })}
      onReveal={props.onReveal}
    >
      {(item, update) => (
        <>
          <FieldRow>
            <EditableText field="name" label={tf("certName")} value={item().name} onChange={(name) => update({ name })} />
            <EditableText field="issuer" label={tf("issuer")} value={item().issuer} onChange={(issuer) => update({ issuer })} />
          </FieldRow>
          <EditableText field="date" label={tf("certDate")} value={item().date} onChange={(date) => update({ date })} />
          <EditableText field="url" label={tf("linkUrl")} value={item().url || ""} onChange={(url) => update({ url })} />
        </>
      )}
    </ItemsSection>
  );
}

function LanguagesSection(props: SectionProps) {
  return (
    <ItemsSection<LanguageItem>
      sectionId={props.section.id}
      items={(props.section.content as { items: LanguageItem[] }).items}
      create={() => ({ id: generateId(), language: "", proficiency: "" })}
      title={(item) => item.language}
      subtitle={(item) => item.proficiency}
      onChange={(items) => props.onUpdate({ items })}
      onReveal={props.onReveal}
    >
      {(item, update) => (
        <>
          <FieldRow>
            <EditableText field="language" label={tf("language")} value={item().language} onChange={(language) => update({ language })} />
            <EditableText field="proficiency" label={tf("proficiency")} value={item().proficiency} onChange={(proficiency) => update({ proficiency })} />
          </FieldRow>
          <EditableText field="description" label={tf("description")} value={item().description || ""} onChange={(description) => update({ description })} />
        </>
      )}
    </ItemsSection>
  );
}

function CustomSection(props: SectionProps) {
  return (
    <ItemsSection<CustomItem>
      sectionId={props.section.id}
      items={(props.section.content as { items: CustomItem[] }).items}
      create={() => ({ id: generateId(), title: "", description: "" })}
      title={(item) => item.title}
      subtitle={(item) => item.date}
      onChange={(items) => props.onUpdate({ items })}
      onReveal={props.onReveal}
    >
      {(item, update) => (
        <>
          <FieldRow>
            <EditableText field="title" label={tf("customTitle")} value={item().title} onChange={(title) => update({ title })} />
            <EditableText field="date" label={tf("customDate")} value={item().date || ""} onChange={(date) => update({ date })} />
          </FieldRow>
          <EditableRichText
            field="description"
            label={tf("description")}
            value={item().description}
            onChange={(description) => update({ description })}
            aiContext={{ sectionId: props.section.id, sectionTitle: props.section.title, itemId: item().id, item: item().title }}
          />
        </>
      )}
    </ItemsSection>
  );
}

function GitHubSection(props: SectionProps) {
  const items = () => (props.section.content as { items: GitHubRepoItem[] }).items || [];
  const loading = signal<string[]>([]);
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  cleanup(() => timers.forEach((timer) => clearTimeout(timer)));
  /** 条目可能在读取期间被移动或改了地址：按 id 与地址重新定位，找不到就丢弃结果。 */
  const locate = (id: string, url: string) => items().findIndex((entry) => entry.id === id && plainText(entry.repoUrl) === plainText(url));
  const patch = (index: number, data: Partial<GitHubRepoItem>) => props.onUpdate({ items: items().map((item, i) => (i === index ? { ...item, ...data } : item)) });

  const fetchRepo = async (id: string, url: string, starsOnly = false) => {
    if (locate(id, url) < 0) return;
    loading.update((ids) => [...ids, id]);
    try {
      const data = await api.aiFetchGithubRepo(plainText(url));
      const index = locate(id, url);
      if (!data || index < 0) return;
      const current = items()[index];
      patch(index, starsOnly ? { stars: data.stars } : { name: current.name || data.name, stars: data.stars, language: data.language, description: current.description || data.description });
    } catch (error) {
      // 自动刷新失败不打扰；用户主动读取失败要说明原因。
      if (!starsOnly) toast.error(String(error));
    } finally {
      loading.update((ids) => ids.filter((entry) => entry !== id));
    }
  };
  const changeUrl = (item: GitHubRepoItem, index: number, value: string) => {
    patch(index, { repoUrl: value });
    clearTimeout(timers.get(item.id));
    if (plainText(value) === plainText(item.repoUrl) || !GITHUB_REPO_RE.test(plainText(value))) return;
    timers.set(item.id, setTimeout(() => void fetchRepo(item.id, value), REPO_FETCH_DELAY_MS));
  };
  // 打开模块时刷新一次各仓库的星标数。
  for (const item of items()) if (GITHUB_REPO_RE.test(plainText(item.repoUrl))) void fetchRepo(item.id, item.repoUrl, true);

  return (
    <ItemsSection<GitHubRepoItem>
      sectionId={props.section.id}
      items={items()}
      create={() => ({ id: generateId(), repoUrl: "", name: "", stars: 0, language: "", description: "" })}
      title={(item) => plainText(item.name || item.repoUrl)}
      onChange={(next) => props.onUpdate({ items: next })}
      onReveal={props.onReveal}
    >
      {(item, update) => (
        <>
          <EditableText field="name" label={tf("projectName")} value={item().name} onChange={(name) => update({ name })} />
          <EditableText field="repoUrl" label={tf("repoUrl")} value={item().repoUrl} onChange={(value) => changeUrl(item(), items().indexOf(item()), value)} />
          <If when={item().name}>
            <View class="flex-row flex-wrap items-center gap-2">
              <Text class="text-xs font-medium text-app-text">{plainText(item().name)}</Text>
              <If when={item().stars > 0}>
                <View class="flex-row items-center gap-0.5">
                  <Icon name="star" size={12} color="app-status-warning" />
                  <Text class="text-xs text-app-text-secondary">{item().stars.toLocaleString()}</Text>
                </View>
              </If>
              <If when={item().language}>
                <View class="flex-row items-center gap-0.5">
                  <Icon name="codeXml" size={12} color="app-text-secondary" />
                  <Text class="text-xs text-app-text-secondary">{item().language}</Text>
                </View>
              </If>
              <Button
                variant="ghost"
                size="icon-xs"
                icon={loading().includes(item().id) ? "loaderCircle" : "refreshCw"}
                label={tf("repoUrl")}
                disabled={loading().includes(item().id)}
                onPress={() => void fetchRepo(item().id, item().repoUrl)}
              />
            </View>
          </If>
          <EditableRichText field="description" label={tf("description")} value={item().description} onChange={(description) => update({ description })} />
        </>
      )}
    </ItemsSection>
  );
}

function QrCodesSection(props: SectionProps) {
  const items = () => (props.section.content as { items: QrCodeItem[] }).items || [];
  const change = (next: QrCodeItem[]) => props.onUpdate({ items: next });
  const invalid = signal<string[]>([]);
  const setInvalid = (id: string, bad: boolean) => invalid.update((ids) => (bad ? [...new Set([...ids, id])] : ids.filter((entry) => entry !== id)));
  const detect = () => {
    const detected = extractUrlsFromResume(useResumeStore.getState().sections);
    const existing = new Set(items().map((qr) => qr.url.toLowerCase()));
    const added = detected.filter((qr) => !existing.has(qr.url.toLowerCase()));
    if (added.length) change([...items(), ...added]);
  };
  return (
    <View class="gap-2">
      <View class="flex-row justify-end">
        <TextAction icon="sparkles" onPress={detect}>
          {tf("qrAutoGenerate")}
        </TextAction>
      </View>
      <Sortable items={items()} itemKey={(qr) => qr.id} class="gap-2" onMove={(from, to) => change(moveItem(items(), from, to))}>
        {(qr, index, handle) => (
          <FieldScopeContext.Provider value={{ sectionId: props.section.id, itemId: qr().id }}>
            <View class="flex-row items-start gap-1.5">
              <Grip handle={handle} label={t("editor.items.drag")} class="mt-1" />
              <View class="w-28 shrink-0">
                <RichTextInput
                  value={qr().label}
                  field="label"
                  label={tf("qrLabel")}
                  placeholder={tf("qrLabel")}
                  collapseOnBlur
                  onChange={(label) => change(items().map((item, i) => (i === index() ? { ...item, label } : item)))}
                />
              </View>
              <View class="min-w-0 flex-1 gap-1">
                <Input
                  label={tf("qrUrl")}
                  placeholder={tf("qrUrl")}
                  value={qr().url}
                  onChange={(url) => {
                    change(items().map((item, i) => (i === index() ? { ...item, url } : item)));
                    if (!url.trim() || isValidQrUrl(url)) setInvalid(qr().id, false);
                  }}
                  onBlur={() => setInvalid(qr().id, !!qr().url.trim() && !isValidQrUrl(qr().url))}
                />
                <If when={invalid().includes(qr().id)}>
                  <Text class="text-[11px] text-destructive">{tf("qrUrlInvalid")}</Text>
                </If>
              </View>
              <Button variant="ghost" size="icon-xs" icon="x" label={tf("removeLink")} class="mt-1.5" onPress={() => change(items().filter((_, i) => i !== index()))} />
            </View>
          </FieldScopeContext.Provider>
        )}
      </Sortable>
      <TextAction icon="plus" onPress={() => change([...items(), { id: `qr-${Date.now()}`, label: "", url: "" }])}>
        {tf("qrAdd")}
      </TextAction>
    </View>
  );
}

export const SECTION_EDITORS: Record<string, (props: SectionProps) => ReturnType<typeof SummarySection>> = {
  personal_info: PersonalInfoSection,
  summary: SummarySection,
  work_experience: WorkExperienceSection,
  education: EducationSection,
  skills: SkillsSection,
  projects: ProjectsSection,
  certifications: CertificationsSection,
  languages: LanguagesSection,
  github: GitHubSection,
  qr_codes: QrCodesSection,
  custom: CustomSection,
};
