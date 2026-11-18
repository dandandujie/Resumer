import { effect, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import * as api from "../../lib/api";
import { zh } from "../../lib/locale";
import { navigate } from "../../lib/router";
import { useThemePresetsStore } from "../../stores/theme-presets-store";
import { Button } from "../../ui/Button";
import { Input, Label } from "../../ui/Field";
import { Icon } from "../../ui/Icon";
import { Dialog } from "../../ui/Overlay";

const TEMPLATE_OPTIONS = [
  { id: "classic", name: "Classic", descZh: "经典单栏排版，稳重通用", descEn: "Classic single column, versatile" },
  { id: "modern", name: "Modern", descZh: "现代双栏，深色侧边栏", descEn: "Two-column with dark sidebar" },
];

// 版式缩略图画的是简历纸张的结构示意，颜色属于纸张而非应用界面，故不取应用语义色。
function Block(props: { light?: boolean }) {
  const bar = props.light ? "bg-white/30" : "bg-zinc-300/90";
  return (
    <View class="gap-[3px]">
      <View class={`mb-1 h-1 w-8 rounded-full ${props.light ? "bg-white/70" : "bg-indigo-500"}`} />
      <View class={`h-[3px] w-full rounded-full ${bar}`} />
      <View class={`h-[3px] w-[85%] rounded-full ${bar}`} />
    </View>
  );
}

/** 各版式的结构示意：单栏居中抬头，或深色侧栏双栏。 */
export function TemplateThumbnail(props: { template: string }) {
  const shell = "aspect-[3/4] w-full overflow-hidden rounded-md border border-zinc-200 bg-white shadow-sm";
  return (
    <If
      when={props.template === "modern"}
      else={
        <View class={`${shell} p-2`}>
          <View class="mx-auto mb-2 w-2/3 items-center gap-1 border-b border-zinc-300 pb-1.5">
            <View class="h-[5px] w-12 rounded-full bg-zinc-500" />
            <View class="h-[3px] w-8 rounded-full bg-zinc-300" />
          </View>
          <View class="gap-2">
            <Block />
            <Block />
            <Block />
          </View>
        </View>
      }
    >
      <View class={`${shell} flex-row`}>
        <View class="w-[38%] gap-2 bg-linear-160 from-slate-800 to-slate-900 p-2">
          <View class="mx-auto mt-1 size-5 rounded-full bg-white/25" />
          <View class="mx-auto h-1 w-10 rounded-full bg-white/80" />
          <View class="mt-2 gap-2">
            <Block light />
            <Block light />
          </View>
        </View>
        <View class="flex-1 gap-2 p-2">
          <Block />
          <Block />
          <Block />
        </View>
      </View>
    </If>
  );
}

const emptyContent = (type: string) =>
  type === "personal_info"
    ? { fullName: "", jobTitle: "", email: "", phone: "", location: "" }
    : type === "summary"
      ? { text: "" }
      : type === "skills"
        ? { categories: [] }
        : { items: [] };

export function CreateResumeDialog(props: { open: boolean; onClose: () => void; onImport: () => void }) {
  const presets = () => useThemePresetsStore().presets;
  effect(() => {
    if (props.open) void useThemePresetsStore.getState().load();
  });
  const title = signal("");
  const template = signal("classic");
  const moreLayouts = signal(false);
  const creating = signal(false);
  const error = signal("");

  const close = () => {
    props.onClose();
    title.set("");
    template.set("classic");
    moreLayouts.set(false);
    error.set("");
  };
  const create = async () => {
    creating.set(true);
    error.set("");
    try {
      const preset = presets().find((p) => `saved:${p.id}` === template());
      const id = await api.createResume({
        title: title() || undefined,
        template: preset?.template || (preset ? "classic" : template()),
        themeConfig: preset?.theme,
        sections: preset?.sections?.map((s, sortOrder) => ({ ...s, sortOrder, content: emptyContent(s.type) })),
      });
      close();
      navigate({ name: "editor", id });
    } catch (caught) {
      error.set(caught instanceof Error ? caught.message : t("dashboard.createFailed"));
    } finally {
      creating.set(false);
    }
  };

  return (
    <Dialog
      open={props.open}
      width={896}
      title={t("dashboard.createResume")}
      description={t("dashboard.createResumeDescription")}
      closeLabel={t("common.cancel")}
      onClose={close}
      footer={
        <View class="flex-1 flex-row justify-between">
          <Button
            variant="ghost"
            onPress={() => {
              close();
              props.onImport();
            }}
          >
            {t("import.title")}
          </Button>
          <View class="flex-row gap-2">
            <Button variant="outline" onPress={close}>
              {t("common.cancel")}
            </Button>
            <Button variant="primary" disabled={creating()} onPress={() => void create()}>
              {creating() ? t("common.loading") : t("common.create")}
            </Button>
          </View>
        </View>
      }
    >
      <View class="gap-4 py-4">
        <Text class="text-xs leading-6 text-app-text-muted">
          {zh() ? "可以直接创建：使用标准排版，名称和内容稍后补充。" : "Create right away with the standard layout; add the name and content later."}
        </Text>
        <Input testID="create-title" placeholder={t("dashboard.titlePlaceholder")} value={title()} onChange={title.set} onSubmit={() => void create()} />
        <View>
          <BaseButton
            onPress={() => moreLayouts.update((open) => !open)}
            class="flex-row items-center gap-1 self-start focus:outline-2 focus:outline-offset-[3px] focus:outline-app-accent"
          >
            <View class={moreLayouts() ? "" : "-rotate-90"}>
              <Icon name="chevronDown" size={14} color="app-text" />
            </View>
            <Text class="text-sm text-app-text">{zh() ? "选择其他版式（可选）" : "Choose another layout (optional)"}</Text>
          </BaseButton>
          <If when={moreLayouts()}>
            <View class="mt-3 gap-2">
              <Label>{t("editor.toolbar.template")}</Label>
              <View class="grid grid-cols-2 gap-3">
                <Each of={TEMPLATE_OPTIONS} key={(option) => option.id}>
                  {(option) => (
                    <BaseButton
                      selected={template() === option().id}
                      onPress={() => template.set(option().id)}
                      class="rounded-lg border-2 border-app-border p-2 hover:border-app-accent selected:border-app-accent selected:bg-app-accent-soft focus:outline-2 focus:outline-offset-[3px] focus:outline-app-accent"
                    >
                      <TemplateThumbnail template={option().id} />
                      <View class="mt-2 flex-row items-center justify-between">
                        <Text class="text-sm font-semibold text-app-text">{option().name}</Text>
                        <If when={template() === option().id}>
                          <Icon name="check" size={14} color="app-accent" />
                        </If>
                      </View>
                      <Text class="mt-0.5 text-[11px] text-app-text-muted">{zh() ? option().descZh : option().descEn}</Text>
                    </BaseButton>
                  )}
                </Each>
              </View>
            </View>
          </If>
        </View>
        <If when={presets().length > 0}>
          <View accessibilityLabel={zh() ? "我的模板" : "My templates"} class="gap-2">
            <Text class="text-sm font-semibold text-app-text">{zh() ? "我的模板" : "My templates"}</Text>
            <View class="grid grid-cols-3 gap-2">
              <Each of={presets()} key={(preset) => preset.id}>
                {(preset) => (
                  <BaseButton
                    selected={template() === `saved:${preset().id}`}
                    onPress={() => template.set(`saved:${preset().id}`)}
                    class="min-w-0 rounded-(--radius-control) border border-app-border bg-app-control p-2 hover:bg-app-hover/40 selected:border-transparent selected:bg-app-accent-soft focus:outline-2 focus:outline-offset-[3px] focus:outline-app-accent"
                  >
                    <TemplateThumbnail template={preset().template || "classic"} />
                    <Text class="mt-1 truncate text-center text-xs font-medium text-app-text">{preset().name}</Text>
                  </BaseButton>
                )}
              </Each>
            </View>
          </View>
        </If>
        <If when={error()}>
          <Text role="alert" class="text-sm text-destructive">
            {error()}
          </Text>
        </If>
      </View>
    </Dialog>
  );
}
