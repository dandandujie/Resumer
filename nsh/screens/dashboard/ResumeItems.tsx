import { signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import { appLocale, zh } from "../../lib/locale";
import type { ResumeWorkspaceMetadata } from "../../lib/resume-workspace-api";
import { plainText } from "../../lib/resume-text";
import { navigate } from "../../lib/router";
import { OPEN_STATUSES, useJournalStore } from "../../stores/journal-store";
import type { Resume } from "../../types/resume";
import { Button } from "../../ui/Button";
import { Input } from "../../ui/Field";
import { Icon } from "../../ui/Icon";
import { Menu } from "../../ui/Overlay";

export interface ResumeItemProps {
  resume: Resume;
  onDelete: () => void;
  onDuplicate: () => void;
  onRename: (title: string) => void;
}

const lastEdited = (resume: Resume) =>
  resume.updatedAt ? t("dashboard.lastEdited", { date: new Date(resume.updatedAt).toLocaleDateString(appLocale()) }) : "";

/** 标题的就地重命名：回车或失焦提交，Esc 放弃。 */
function useRename(props: ResumeItemProps) {
  const renaming = signal(false);
  const draft = signal("");
  const commit = () => {
    if (!renaming()) return;
    const title = draft().trim();
    renaming.set(false);
    if (title && title !== props.resume.title) props.onRename(title);
  };
  return {
    renaming,
    start: () => {
      draft.set(props.resume.title);
      renaming.set(true);
    },
    field: () => (
      <Input
        autoFocus
        selectAll
        value={draft()}
        label={t("common.rename")}
        class="w-full"
        onChange={draft.set}
        onSubmit={commit}
        onBlur={commit}
        onKeyPress={(key) => key === "Escape" && renaming.set(false)}
      />
    ),
  };
}

function Actions(props: { onDelete: () => void; onDuplicate: () => void; onRenameStart: () => void }) {
  return (
    <Menu
      wideIcons
      trigger={
        <BaseButton accessibilityLabel={t("editor.toolbar.more")} class="rounded-md p-1.5 hover:bg-app-hover focus:outline-2 focus:outline-app-accent">
          <Icon name="ellipsisVertical" size={16} color="app-text-muted" />
        </BaseButton>
      }
      items={[
        { label: t("common.rename"), icon: "pencil", onSelect: props.onRenameStart },
        { label: t("common.duplicate"), icon: "copy", onSelect: props.onDuplicate },
        { label: t("common.delete"), icon: "trash2", destructive: true, onSelect: props.onDelete },
      ]}
    />
  );
}

/** 这份简历投了几家、几家还在进行中。 */
function ApplicationCount(props: { resumeId: string }) {
  const mine = () => useJournalStore().applications.filter((a) => a.resumeId === props.resumeId);
  const open = () => mine().filter((a) => OPEN_STATUSES.includes(a.status)).length;
  return (
    <If when={mine().length > 0}>
      <View class="shrink-0 flex-row items-center gap-1 rounded-full bg-app-hover px-2 py-0.5">
        <Icon name="send" size={10} color="app-text-secondary" />
        <Text class="text-[10px] font-medium text-app-text-secondary">
          {open() > 0 ? t("dashboard.cardApplicationsOpen", { total: mine().length, open: open() }) : t("dashboard.cardApplications", { total: mine().length })}
        </Text>
      </View>
    </If>
  );
}

export function ResumeListItem(props: ResumeItemProps & { last: boolean }) {
  const rename = useRename(props);
  const summary = () =>
    [props.resume.summary?.jobTitle, props.resume.summary?.latestCompany]
      .filter(Boolean)
      .map((v) => plainText(v!))
      .join(" · ") || (props.resume.template === "original-docx" ? "DOCX" : t("dashboard.cardEmptyHint"));
  return (
    <View
      testID={`resume-${props.resume.id}`}
      role="button"
      accessibilityLabel={props.resume.title}
      onPress={() => !rename.renaming() && navigate({ name: "editor", id: props.resume.id })}
      class="flex-row items-center gap-3 border-app-border bg-app-bg px-4 py-3 transition-colors duration-150 hover:bg-app-surface-muted"
      classList={{ "border-b": !props.last }}
    >
      <View class="size-9 shrink-0 items-center justify-center rounded-lg bg-app-surface">
        <Icon name="fileText" size={18} color="app-accent" />
      </View>
      <View class="min-w-0 flex-1">
        <If when={rename.renaming()} else={<Text class="truncate text-[13px] font-medium text-app-text">{props.resume.title}</Text>}>
          {rename.field()}
        </If>
        <Text class="mt-1 truncate text-[11px] text-app-text-muted">{summary()}</Text>
      </View>
      <ApplicationCount resumeId={props.resume.id} />
      <Text class="shrink-0 text-xs text-app-text-muted">{lastEdited(props.resume)}</Text>
      <Actions onDelete={props.onDelete} onDuplicate={props.onDuplicate} onRenameStart={rename.start} />
    </View>
  );
}

/** 卡片上半部：姓名与职位、最近经历、技能。 */
function ContentPreview(props: { resume: Resume }) {
  const s = () => props.resume.summary;
  const skills = () => s()?.skills ?? [];
  const hasExperience = () => !!(s()?.latestCompany || s()?.latestPosition);
  const empty = () => !(s()?.fullName || s()?.jobTitle) && !hasExperience() && !skills().length;
  return (
    <View class="h-28 w-full overflow-hidden rounded-md border border-app-border bg-app-bg">
      <If
        when={props.resume.template !== "original-docx"}
        else={
          <View class="flex-1 justify-center px-4">
            <Text class="text-sm font-semibold text-app-text">DOCX</Text>
            <Text class="mt-1 text-xs text-app-text-muted">{t("dashboard.originalDocument")}</Text>
          </View>
        }
      >
        <If
          when={!empty()}
          else={
            <View class="flex-1 items-center justify-center gap-1 px-3">
              <Text class="text-xs font-medium text-app-text-muted">{t("dashboard.cardEmptyTitle")}</Text>
              <Text class="text-[11px] text-app-text-muted opacity-70">{t("dashboard.cardEmptyHint")}</Text>
            </View>
          }
        >
          <View class="flex-1 p-3">
            <View class="min-w-0 flex-row items-baseline gap-1.5 pr-8">
              <Text class="shrink truncate text-[13px] font-semibold text-app-text">{plainText(s()?.fullName || "") || t("dashboard.cardNoName")}</Text>
              <If when={s()?.jobTitle}>
                <Text class="shrink truncate text-[11px] text-app-text-muted">{plainText(s()?.jobTitle || "")}</Text>
              </If>
            </View>
            <If when={hasExperience()}>
              <Text class="mt-1 truncate text-[11px] text-app-text-secondary">
                {[s()?.latestCompany, s()?.latestPosition]
                  .filter(Boolean)
                  .map((v) => plainText(v!))
                  .join(" · ")}
              </Text>
            </If>
            <View class="mt-auto max-h-[38px] flex-row flex-wrap gap-1 overflow-hidden">
              <Each of={skills().slice(0, 4)}>
                {(skill) => (
                  <View class="max-w-28 rounded bg-app-surface px-1.5 py-0.5">
                    <Text class="truncate text-[10px] font-medium text-app-text">{plainText(skill())}</Text>
                  </View>
                )}
              </Each>
              <If when={skills().length > 4}>
                <View class="rounded-full bg-app-hover px-1.5 py-0.5">
                  <Text class="text-[10px] text-app-text-muted">+{skills().length - 4}</Text>
                </View>
              </If>
            </View>
          </View>
        </If>
      </If>
      <View class="absolute top-2 right-2 rounded bg-app-surface px-1.5 py-0.5">
        <Text class="text-[9px] font-medium tracking-wide text-app-text-muted">{(props.resume.language || "zh").toUpperCase()}</Text>
      </View>
    </View>
  );
}

export function ResumeCard(props: ResumeItemProps) {
  const rename = useRename(props);
  return (
    <View
      testID={`resume-${props.resume.id}`}
      role="button"
      accessibilityLabel={props.resume.title}
      onPress={() => !rename.renaming() && navigate({ name: "editor", id: props.resume.id })}
      class="overflow-hidden rounded-[10px] border border-app-border bg-app-bg transition-colors duration-150 hover:border-app-accent/50"
    >
      <View class="bg-app-surface p-3">
        <ContentPreview resume={props.resume} />
      </View>
      <View class="flex-row items-start justify-between gap-2 p-3">
        <View class="min-w-0 flex-1">
          <If when={rename.renaming()} else={<Text class="truncate text-sm font-semibold text-app-text">{props.resume.title}</Text>}>
            {rename.field()}
          </If>
          <View class="mt-1.5 flex-row items-center gap-1.5">
            <View class="size-1.5 rounded-full bg-app-accent" />
            <Text class="min-w-0 flex-1 truncate text-[11px] text-app-text-muted">{lastEdited(props.resume)}</Text>
            <ApplicationCount resumeId={props.resume.id} />
          </View>
        </View>
        <Actions onDelete={props.onDelete} onDuplicate={props.onDuplicate} onRenameStart={rename.start} />
      </View>
    </View>
  );
}

/** 归属与改稿入口：两种视图里都常显，不依赖悬停菜单。 */
export function WorkspaceLink(props: { resumeId: string; metadata: ResumeWorkspaceMetadata; targetCount: number }) {
  const m = () => props.metadata;
  const derived = () => !!m().sourceResumeId;
  const summary = () =>
    derived()
      ? `${zh() ? "定向稿 · 来源：" : "Target · Source: "}${m().sourceTitle || m().baseTitle} · ${m().context?.goal || ""}${m().baseMissing ? (zh() ? "（基础已删除）" : " (base deleted)") : ""}`
      : zh()
        ? `基础简历 · ${props.targetCount} 份定向稿`
        : `Base resume · ${props.targetCount} targeted versions`;
  return (
    <View class="flex-row flex-wrap items-center justify-between gap-2 border-t border-app-border bg-app-bg px-4 py-2">
      <Text class="min-w-0 flex-1 truncate text-[11px] text-app-text-muted">{summary()}</Text>
      <Button
        variant="ghost"
        size="sm"
        trailingIcon="arrowUpRight"
        onPress={() => navigate({ name: "resumeWorkspace", id: m().baseMissing ? props.resumeId : m().baseResumeId || props.resumeId })}
      >
        {derived() ? (zh() ? "查看改稿空间" : "Workspace") : zh() ? "定向改稿" : "Tailor"}
      </Button>
    </View>
  );
}
