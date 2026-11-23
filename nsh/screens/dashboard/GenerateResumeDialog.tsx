import { type JSX, Scroll, signal, Text, View } from "nsh";
import { t } from "nsh/i18n";
import { generateResume } from "../../lib/ai/client-ai-service";
import { appLocale } from "../../lib/locale";
import { navigate } from "../../lib/router";
import { useSettingsStore } from "../../stores/settings-store";
import { useUIStore } from "../../stores/ui-store";
import { Button } from "../../ui/Button";
import { Disclosure } from "../../ui/Controls";
import { Input, Select, Textarea } from "../../ui/Field";
import { Icon } from "../../ui/Icon";
import { Dialog, SECTIONED_DIALOG } from "../../ui/Overlay";
import { LANGUAGE_OPTIONS } from "../editor/dialogs/TranslateDialog";

type GenerateState = "form" | "generating" | "success" | "error";
const tg = (key: string) => t(`generateResume.${key}`);
const BRIEF_PLACEHOLDER =
  "例如：我是应届生，做过一个校园二手交易项目，负责 React 前端和登录功能，想找前端开发实习。也可以直接粘贴散乱的项目笔记或旧简历文字。";

/** 用一段描述生成简历草稿：只整理已提供的事实，缺少的留待补充。 */
export function GenerateResumeDialog(props: { open: boolean; onClose: () => void; onCreated?: () => void }) {
  const aiConfigured = () => Boolean(useSettingsStore().aiApiKey.trim() && useSettingsStore().aiBaseURL.trim());
  const brief = signal("");
  const jobTitle = signal("");
  const years = signal("");
  const skills = signal("");
  const industry = signal("");
  const experience = signal("");
  const language = signal<"zh" | "en">(appLocale());
  const state = signal<GenerateState>("form");
  const error = signal("");
  const more = signal(false);
  const result = signal<{ resumeId: string } | null>(null);
  const empty = () => !brief().trim() && !jobTitle().trim();

  const generate = async () => {
    if (empty()) return;
    if (!aiConfigured()) {
      useUIStore.getState().setSettingsTab("ai");
      useUIStore.getState().openModal("settings");
      return;
    }
    state.set("generating");
    error.set("");
    try {
      const skillsList = skills().split(/[\s,，、]+/).map((s) => s.trim()).filter(Boolean);
      const parts: string[] = [];
      if (brief().trim()) parts.push(`用户提供的真实背景与目标：\n${brief().trim()}\n请只依据已提供的信息整理。未知姓名、公司、日期、成绩等保持空白，不编造经历或量化成果。`);
      if (jobTitle().trim()) parts.push(`Job title: ${jobTitle().trim()}`);
      if (years().trim()) parts.push(`Years of experience: ${Number(years())}`);
      if (industry().trim()) parts.push(`Industry: ${industry().trim()}`);
      if (skillsList.length) parts.push(`Skills: ${skillsList.join(", ")}`);
      if (experience().trim()) parts.push(`Experience / background:\n${experience().trim()}`);
      result.set(await generateResume({ description: parts.join("\n"), language: language() }));
      state.set("success");
      props.onCreated?.();
    } catch (cause) {
      error.set((cause as Error)?.message || "Failed to generate resume");
      state.set("error");
    }
  };
  const close = () => {
    props.onClose();
    state.set("form");
    for (const field of [brief, jobTitle, years, skills, industry, experience, error]) field.set("");
    language.set(appLocale());
    result.set(null);
  };
  const field = (label: string, input: JSX.Element) => (
    <View class="min-w-0 flex-1">
      <Text class="text-sm font-medium text-app-text-secondary">{label}</Text>
      {input}
    </View>
  );
  const status = (icon: "loaderCircle" | "circleCheck" | "triangleAlert", color: "app-accent" | "app-text-secondary" | "app-status-danger", message: string, detail?: string) => (
    <View class="items-center justify-center py-8">
      <Icon name={icon} size={32} color={color} />
      <Text class={`mt-3 text-center text-sm font-medium ${color === "app-status-danger" ? "text-app-status-danger" : "text-app-text-secondary"}`}>{message}</Text>
      {detail ? <Text class="mt-1 text-xs text-app-text-muted">{detail}</Text> : null}
    </View>
  );

  return (
    <Dialog
      {...SECTIONED_DIALOG}
      open={props.open}
      width={672}
      icon="sparkles"
      title={tg("title")}
      description={tg("description")}
      closeLabel={tg("close")}
      onClose={close}
      footer={
        <If when={state() !== "generating"}>
          <Button variant="outline" onPress={close}>
            {tg("close")}
          </Button>
          <If
            when={state() === "success"}
            else={
              <Button testID="generate-confirm" variant="primary" disabled={state() === "form" && empty()} onPress={() => (state() === "error" ? state.set("form") : void generate())}>
                {aiConfigured() ? tg("generate") : "配置 AI 后生成"}
              </Button>
            }
          >
            <Button
              variant="primary"
              onPress={() => {
                const created = result();
                close();
                if (created) navigate({ name: "editor", id: created.resumeId });
              }}
            >
              {tg("openResume")}
            </Button>
          </If>
        </If>
      }
    >
      <Scroll class="my-4 min-h-0 shrink">
        <If when={state() === "form"}>
          <View class="gap-4">
            <View>
              <Text class="text-sm font-medium text-app-text">先说说你做过什么，想找什么工作</Text>
              <Textarea testID="generate-brief" label="用一段话描述经历" class="min-h-[214px] leading-7" placeholder={BRIEF_PLACEHOLDER} value={brief()} onChange={brief.set} />
            </View>
            <Text class="text-xs leading-6 text-app-text-muted">不必先整理成标准简历。AI 会把已有素材编排成草稿，缺少的事实留待你补充。</Text>
            <Disclosure class="rounded-xl border border-app-border p-3" size="sm" tone="app-text" contentClass="mt-4 gap-4" title="补充明确要求（可选）" open={more()} onToggle={() => more.update((open) => !open)}>
              <View class="flex-row gap-3">
                {field(tg("jobTitle"), <Input placeholder={tg("jobTitle")} value={jobTitle()} onChange={jobTitle.set} />)}
                {field(tg("yearsOfExperience"), <Input placeholder="3" label={tg("yearsOfExperience")} value={years()} onChange={(value) => years.set(value.replace(/\D/g, "").slice(0, 2))} />)}
                {field(tg("industry"), <Input placeholder={tg("industry")} value={industry()} onChange={industry.set} />)}
              </View>
              {field(tg("skills"), <Input placeholder={tg("skillsPlaceholder")} value={skills()} onChange={skills.set} />)}
              {field(tg("experience"), <Textarea class="min-h-24" placeholder={tg("experiencePlaceholder")} value={experience()} onChange={experience.set} />)}
            </Disclosure>
            {field(tg("language"), <Select label={tg("language")} value={language()} options={LANGUAGE_OPTIONS} onChange={language.set} />)}
          </View>
        </If>
        <If when={state() === "generating"}>{status("loaderCircle", "app-accent", tg("generating"))}</If>
        <If when={state() === "success"}>{status("circleCheck", "app-text-secondary", tg("success"), tg("successDescription"))}</If>
        <If when={state() === "error"}>{status("triangleAlert", "app-status-danger", error() || tg("error"))}</If>
      </Scroll>
    </Dialog>
  );
}
