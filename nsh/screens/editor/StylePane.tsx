import { type JSX, Scroll, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import { arrangeTemplateSections, captureTemplate, templateMatches } from "../../lib/resume-template";
import {
  CJK_FONTS,
  DEFAULT_LATIN_FOR,
  DEFAULT_THEME,
  FONT_SIZE_STEPS,
  type FontSchemeId,
  LATIN_FONTS,
  type LatinFontId,
  matchPreset,
  MAX_PAGE_MARGIN_MM,
  MAX_THEME_FONT_SIZE,
  MIN_THEME_FONT_SIZE,
  pxToPt,
  resolveTheme,
  THEME_PRESETS,
} from "../../lib/theme-config";
import { useEditorStore } from "../../stores/editor-store";
import { useResumeStore } from "../../stores/resume-store";
import { type CustomThemePreset, useThemePresetsStore } from "../../stores/theme-presets-store";
import type { ResolvedTheme, ThemeConfig } from "../../types/resume";
import { Button } from "../../ui/Button";
import { ColorButton } from "../../ui/ColorPanel";
import { Slider } from "../../ui/Controls";
import { Input, Select } from "../../ui/Field";
import { confirm } from "../../ui/Overlay";
import { PAGE_SCROLLBAR } from "../../ui/Scrollbars";
import { toast } from "../../ui/Toast";

type UpdateTheme = (updates: Partial<ThemeConfig>, options?: { continuous: boolean }) => void;

const PRESET_NAME_MAX = 40;
const DENSITIES = [
  { name: "紧凑", fontSize: 13, lineSpacing: 1.2, sectionSpacing: 5 },
  { name: "适中", fontSize: 14, lineSpacing: 1.35, sectionSpacing: 6 },
  { name: "舒展", fontSize: 15, lineSpacing: 1.5, sectionSpacing: 12 },
] as const;
const MARGIN_SIDES = ["top", "right", "bottom", "left"] as const;
const tt = (key: string, values?: Record<string, unknown>) => t(`themeEditor.${key}`, values);

const Hint = (props: { children: string }) => <Text class="text-xs leading-5 text-app-text-muted">{props.children}</Text>;

/** 统一的分区卡片：标题简洁、内容去重，每项设置只在一处出现。 */
function Section(props: { title: string; action?: JSX.Element; children: JSX.Element }) {
  return (
    <View class="gap-3 rounded-lg border border-app-border bg-app-surface p-3.5">
      <View class="flex-row items-center justify-between gap-2">
        <Text class="text-xs font-semibold tracking-wide text-app-text">{props.title}</Text>
        {props.action}
      </View>
      {props.children}
    </View>
  );
}

/** 一组互斥的选项按钮。 */
function Choices<T extends string>(props: { value: T; options: readonly (readonly [T, string])[]; columns?: number; onChange: (value: T) => void }) {
  return (
    <View class={props.columns ? "grid gap-1.5" : "flex-row flex-wrap gap-1.5"} style={props.columns ? { gridTemplateColumns: `repeat(${props.columns}, minmax(0, 1fr))` } : undefined}>
      <Each of={props.options} key={(option) => option[0]}>
        {(option) => (
          <Button size="sm" variant={props.value === option()[0] ? "selected" : "outline"} onPress={() => props.onChange(option()[0])}>
            {option()[1]}
          </Button>
        )}
      </Each>
    </View>
  );
}

/** 示意图只含版式，不包含姓名、联系方式或经历；保存模板也不保存个人内容。 */
export function TemplateMiniature(props: { template?: string; theme?: ThemeConfig; class?: string }) {
  const theme = () => resolveTheme(props.theme);
  const modern = () => props.template === "modern";
  const lines = (count: number, color: string) =>
    Array.from({ length: count }, (_, i) => <View style={{ height: 2, width: `${92 - (i % 3) * 12}%`, backgroundColor: color, opacity: 0.2 }} />);
  return (
    // 纸张示意固定为白底深字，不随应用浅深色变化。
    <View class={`flex-row overflow-hidden rounded border border-app-border ${props.class ?? "h-24"}`} style={{ backgroundColor: "#ffffff" }}>
      <If when={modern()}>
        <View class="gap-1.5 p-1.5" style={{ width: `${theme().sidebarWidth}%`, backgroundColor: theme().sidebarColor }}>
          <View class="size-2.5 self-center rounded" style={{ backgroundColor: theme().sidebarTextColor, opacity: 0.5 }} />
          {lines(5, theme().sidebarTextColor)}
        </View>
      </If>
      <View class="min-w-0 flex-1 gap-1.5 p-1.5">
        <If when={!modern()}>
          <View style={{ alignItems: theme().headerAlign === "center" ? "center" : "flex-start" }}>
            <View style={{ width: "28%", height: 4, backgroundColor: theme().primaryColor }} />
            <View class="h-px w-full" style={{ backgroundColor: "#e4e4e7" }} />
          </View>
        </If>
        <Each of={[0, 1, 2]}>
          {() => (
            <View class="gap-1">
              <View style={{ height: 3, width: "45%", backgroundColor: theme().primaryColor, borderBottomWidth: 1, borderBottomColor: theme().accentColor }} />
              {lines(3, "#18181b")}
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}

/**
 * 「排版」页签：按使用频率整理为 4 组直观卡片（版式与密度、字体与间距、页眉标题与配色、页边距与模板），
 * 消除重复入口与深层折叠，改任何一项左侧纸面实时生效。
 */
export function StylePane() {
  const presets = () => useThemePresetsStore();
  void useThemePresetsStore.getState().load();
  const resume = () => useResumeStore().currentResume;
  const sections = () => useResumeStore().sections;
  const theme = () => resolveTheme(resume()?.themeConfig);
  const addingPreset = signal(false);
  const presetName = signal("");

  // 滑杆拖动期间只在第一次变化时入栈一次，松手后清除标记；否则一次拖动会塞进几十条撤销记录。
  let dragging = false;
  const updateTheme: UpdateTheme = (updates, options) => {
    if (!resume()) return;
    if (!options?.continuous || !dragging) {
      useEditorStore.getState().pushSnapshot(useResumeStore.getState().sections);
      dragging = !!options?.continuous;
    }
    useResumeStore.getState().updateThemeConfig({ ...theme(), ...updates });
  };
  const endDrag = () => {
    dragging = false;
  };
  const setTemplate = (template: "classic" | "modern") => {
    useEditorStore.getState().pushSnapshot(useResumeStore.getState().sections);
    useResumeStore.getState().setTemplate(template);
  };
  const toggleSidebar = (type: string) =>
    updateTheme({ sidebarTypes: theme().sidebarTypes.includes(type) ? theme().sidebarTypes.filter((value) => value !== type) : [...theme().sidebarTypes, type] });
  const setMargin = (side: (typeof MARGIN_SIDES)[number], value: number) => {
    if (Number.isFinite(value)) updateTheme({ margin: { ...theme().margin, [side]: Math.max(0, Math.min(MAX_PAGE_MARGIN_MM, value)) } });
  };
  const activeDensity = () =>
    DENSITIES.find((d) => d.fontSize === theme().fontSize && Math.abs(d.lineSpacing - theme().lineSpacing) < 0.01 && d.sectionSpacing === theme().sectionSpacing)?.name ?? null;
  const activePreset = () => matchPreset(theme(), { ...Object.fromEntries(presets().presets.map((preset) => [preset.id, preset.theme])), ...THEME_PRESETS });
  const duplicateName = () => ["标准", "standard", ...presets().presets.map((preset) => preset.name.toLowerCase())].includes(presetName().trim().toLowerCase());
  const closeAdding = () => {
    addingPreset.set(false);
    presetName.set("");
  };
  const savePreset = async () => {
    const current = resume();
    if (!presetName().trim() || duplicateName() || presets().saving) return;
    try {
      const layout = current ? captureTemplate({ ...current, sections: useResumeStore.getState().sections }) : undefined;
      await useThemePresetsStore.getState().add(presetName(), theme(), layout);
      closeAdding();
      toast.success(tt("custom.saved"));
    } catch {
      toast.error(tt("custom.saveFailed"));
    }
  };
  const applyPreset = (preset: CustomThemePreset) => {
    const store = useResumeStore.getState();
    useEditorStore.getState().pushSnapshot(store.sections);
    store.updateThemeConfig(preset.theme);
    if (preset.template) store.setTemplate(preset.template);
    store.reorderSections(arrangeTemplateSections(useResumeStore.getState().sections, preset.sections));
  };
  const removePreset = async (preset: CustomThemePreset) => {
    const confirmed = await confirm({
      title: tt("custom.delete", { name: preset.name }),
      description: tt("custom.deleteHint"),
      confirmLabel: t("common.delete"),
      cancelLabel: t("common.cancel"),
      destructive: true,
    });
    if (!confirmed) return;
    useThemePresetsStore.getState().remove(preset.id).catch(() => toast.error(tt("custom.deleteFailed")));
  };
  const fontSizeLabel = () => {
    const step = FONT_SIZE_STEPS.find((entry) => entry.px === theme().fontSize);
    return step ? tt(`fontSizeStep.${step.key}`) : tt("fontSizeStep.custom", { pt: pxToPt(theme().fontSize) });
  };
  const labelled = (label: string, content: JSX.Element) => (
    <View class="gap-1.5">
      <Text class="text-xs text-app-text-muted">{label}</Text>
      {content}
    </View>
  );

  return (
    <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 flex-1" accessibilityLabel={tt("title")}>
      <View class="min-w-0 gap-3.5 p-4">
        <If when={resume()}>
          <Section title="版式与密度">
            <View class="flex-row gap-2">
              <Each of={["classic", "modern"] as const}>
                {(template) => (
                  <BaseButton
                    selected={resume()!.template === template()}
                    onPress={() => setTemplate(template())}
                    class="min-w-0 flex-1 gap-2 rounded-(--radius-control) border border-app-border bg-app-control p-2 transition-colors hover:bg-app-hover/40 selected:border-app-accent selected:bg-app-accent-soft"
                  >
                    <TemplateMiniature template={template()} theme={theme()} />
                    <Text class="text-center text-xs font-medium text-app-text">{template() === "classic" ? "单栏" : "双栏"}</Text>
                  </BaseButton>
                )}
              </Each>
            </View>
            {labelled(
              "一键密度",
              <View class="grid grid-cols-3 gap-1.5">
                <Each of={DENSITIES} key={(density) => density.name}>
                  {(density) => (
                    <Button
                      size="sm"
                      variant={activeDensity() === density().name ? "selected" : "outline"}
                      onPress={() => updateTheme({ fontSize: density().fontSize, lineSpacing: density().lineSpacing, sectionSpacing: density().sectionSpacing })}
                    >
                      {density().name}
                    </Button>
                  )}
                </Each>
              </View>,
            )}
            <If when={resume()!.template === "modern"}>
              <View class="gap-2.5 border-t border-app-border pt-3">
                <View class="flex-row items-center justify-between">
                  <Text class="text-xs text-app-text-muted">侧栏宽度</Text>
                  <Text class="text-xs font-medium text-app-text">{`${theme().sidebarWidth}%`}</Text>
                </View>
                <Slider label="侧栏宽度" min={25} max={45} step={1} value={theme().sidebarWidth} onChange={(sidebarWidth) => updateTheme({ sidebarWidth }, { continuous: true })} onCommit={endDrag} />
                <View class="flex-row items-center justify-between">
                  <Text class="text-xs text-app-text-muted">侧栏底色</Text>
                  <ColorButton class="w-20" label="侧栏颜色" value={theme().sidebarColor} onChange={(sidebarColor) => updateTheme({ sidebarColor }, { continuous: true })} onCommit={endDrag} />
                </View>
                {labelled(
                  "放在侧栏的模块（点击切换）",
                  <View class="flex-row flex-wrap gap-1.5">
                    <Each of={sections().filter((s) => s.type !== "personal_info")} key={(section) => section.id}>
                      {(section) => (
                        <Button size="xs" variant={theme().sidebarTypes.includes(section().type) ? "selected" : "outline"} onPress={() => toggleSidebar(section().type)}>
                          {section().title}
                        </Button>
                      )}
                    </Each>
                  </View>,
                )}
              </View>
            </If>
          </Section>
        </If>

        <Section title="字体与间距">
          <View class="grid grid-cols-2 gap-2">
            {labelled(
              tt("cjkFont.label"),
              <Select
                label={tt("cjkFont.label")}
                value={theme().fontScheme}
                options={(Object.keys(CJK_FONTS) as FontSchemeId[]).map((id) => ({ value: id, label: tt(`cjkFont.${id}`) }))}
                onChange={(fontScheme) => updateTheme({ fontScheme, latinFont: DEFAULT_LATIN_FOR[fontScheme] })}
              />,
            )}
            {labelled(
              tt("latinFont.label"),
              <Select
                label={tt("latinFont.label")}
                value={theme().latinFont}
                options={(Object.keys(LATIN_FONTS) as LatinFontId[]).map((id) => ({ value: id, label: tt(`latinFont.${id}`) }))}
                onChange={(latinFont) => updateTheme({ latinFont })}
              />,
            )}
          </View>
          <View class="gap-2">
            <View class="flex-row items-center justify-between">
              <Text class="text-xs text-app-text-muted">{tt("fontSizeLabel")}</Text>
              <Text class="text-xs font-medium text-app-text">{fontSizeLabel()}</Text>
            </View>
            <View class="grid grid-cols-4 gap-1">
              <Each of={FONT_SIZE_STEPS} key={(step) => step.key}>
                {(step) => (
                  <Button variant={theme().fontSize === step().px ? "selected" : "outline"} size="xs" onPress={() => updateTheme({ fontSize: step().px })}>
                    {tt(`fontSizeStep.${step().key}`).replace(/\s*\(.*\)/, "")}
                  </Button>
                )}
              </Each>
            </View>
            <Slider label={tt("fontSizeLabel")} min={MIN_THEME_FONT_SIZE} max={MAX_THEME_FONT_SIZE} step={0.5} value={theme().fontSize} onChange={(fontSize) => updateTheme({ fontSize }, { continuous: true })} onCommit={endDrag} />
          </View>
          <View class="gap-1.5">
            <View class="flex-row items-center justify-between">
              <Text class="text-xs text-app-text-muted">{tt("lineSpacing")}</Text>
              <Text class="text-xs font-medium text-app-text">{theme().lineSpacing.toFixed(2)}</Text>
            </View>
            <Slider label={tt("lineSpacing")} min={1} max={2} step={0.05} value={theme().lineSpacing} onChange={(lineSpacing) => updateTheme({ lineSpacing }, { continuous: true })} onCommit={endDrag} />
          </View>
          <View class="gap-1.5">
            <View class="flex-row items-center justify-between">
              <Text class="text-xs text-app-text-muted">{tt("sectionSpacing")}</Text>
              <Text class="text-xs font-medium text-app-text">{`${theme().sectionSpacing}px`}</Text>
            </View>
            <Slider label={tt("sectionSpacing")} min={0} max={24} step={1} value={theme().sectionSpacing} onChange={(sectionSpacing) => updateTheme({ sectionSpacing }, { continuous: true })} onCommit={endDrag} />
          </View>
        </Section>

        <Section title="页眉、标题与配色">
          <View class="grid grid-cols-2 gap-2">
            {labelled(
              "页眉对齐",
              <Choices columns={2} value={theme().headerAlign} options={[["center", "居中"], ["left", "左对齐"]] as const} onChange={(headerAlign) => updateTheme({ headerAlign })} />,
            )}
            {labelled(
              "照片位置",
              <Select
                label="照片位置"
                value={theme().photoPosition}
                options={([
                  { value: "left", label: "左侧" },
                  { value: "right", label: "右侧" },
                  { value: "hidden", label: "隐藏" },
                ] as const).filter((opt) => resume()?.template !== "modern" || opt.value !== "right")}
                onChange={(photoPosition) => updateTheme({ photoPosition })}
              />,
            )}
          </View>
          {labelled(
            tt("headingStyle"),
            <Choices
              columns={3}
              value={theme().headingStyle}
              options={[
                ["underline", "下划线"],
                ["plain", "纯文字"],
                ["filled", "色块"],
              ] as const}
              onChange={(headingStyle) => updateTheme({ headingStyle })}
            />,
          )}
          <View class="grid grid-cols-2 gap-2">
            {labelled(
              tt("dateStyle"),
              <Select
                label={tt("dateStyle")}
                value={theme().dateStyle}
                options={[
                  { value: "dot", label: "2022.07" },
                  { value: "dash", label: "2022-07" },
                  { value: "cn", label: "2022年7月" },
                ]}
                onChange={(dateStyle) => updateTheme({ dateStyle })}
              />,
            )}
            <View class="gap-1.5">
              <Text class="text-xs text-app-text-muted">{tt("colors")}</Text>
              <View class="flex-row gap-1.5">
                <View class="min-w-0 flex-1">
                  <ColorButton label={tt("titleColor")} value={theme().primaryColor} onChange={(color) => updateTheme({ primaryColor: color, accentColor: color }, { continuous: true })} onCommit={endDrag} />
                </View>
                <View class="min-w-0 flex-1">
                  <ColorButton label={tt("bodyColor")} value={theme().bodyColor} onChange={(bodyColor) => updateTheme({ bodyColor }, { continuous: true })} onCommit={endDrag} />
                </View>
              </View>
            </View>
          </View>
        </Section>

        <Section
          title={`${tt("pageMargin")} (mm)`}
          action={
            <Button variant="ghost" size="xs" icon="rotateCcw" onPress={() => updateTheme(DEFAULT_THEME)}>
              {tt("reset")}
            </Button>
          }
        >
          <View class="flex-row gap-1.5">
            <Each of={MARGIN_SIDES}>
              {(side) => (
                <View class="min-w-0 flex-1 items-center gap-1">
                  <Text class="text-[10px] text-app-text-muted">{tt(`margin.${side()}`)}</Text>
                  <Input label={tt(`margin.${side()}`)} value={String(theme().margin[side()])} onChange={(value) => setMargin(side(), Number(value))} />
                </View>
              )}
            </Each>
          </View>
        </Section>

        <Section title="我的模板">
          <View class="gap-2">
            <View class="justify-center">
              <Button variant={activePreset() === "standard" ? "selected" : "outline"} size="sm" class="w-full justify-start" onPress={() => updateTheme(THEME_PRESETS.standard)}>
                {tt("preset.standard")}
              </Button>
              {activePreset() === "standard" ? <Text class="pointer-events-none absolute right-3 text-xs text-app-accent">✓</Text> : null}
            </View>
            <Each of={presets().presets} key={(preset) => preset.id}>
              {(preset) => (
                <View class="flex-row items-center gap-2">
                  <BaseButton
                    selected={!!resume() && templateMatches({ ...resume()!, sections: sections() }, preset())}
                    accessibilityLabel={preset().name}
                    onPress={() => applyPreset(preset())}
                    class="min-w-0 flex-1 flex-row items-center gap-2 rounded-(--radius-control) border border-app-border bg-app-control px-3 py-1.5 transition-colors hover:bg-app-hover/40 selected:border-app-accent selected:bg-app-accent-soft"
                  >
                    <View class="w-10 shrink-0">
                      <TemplateMiniature class="h-12" template={preset().template || resume()?.template} theme={preset().theme} />
                    </View>
                    <Text class="min-w-0 flex-1 truncate text-xs font-medium text-app-text">{preset().name}</Text>
                  </BaseButton>
                  <Button variant="ghost" size="icon-sm" icon="trash2" label={tt("custom.delete", { name: preset().name })} disabled={presets().saving} onPress={() => void removePreset(preset())} />
                </View>
              )}
            </Each>
            <If when={presets().loading}>
              <Hint>{tt("custom.loading")}</Hint>
            </If>
            <If when={presets().loadError}>
              <View role="alert" class="flex-row flex-wrap items-center gap-2">
                <Text class="text-xs text-destructive">{tt("custom.loadFailed")}</Text>
                <Button variant="outline" size="xs" onPress={() => void useThemePresetsStore.getState().load()}>
                  {tt("custom.retry")}
                </Button>
              </View>
            </If>
            <If
              when={addingPreset()}
              else={
                <Button variant="outline" size="sm" icon="plus" class="w-full" disabled={!presets().loaded || presets().saving} onPress={() => addingPreset.set(true)}>
                  保存当前排版为模板
                </Button>
              }
            >
              <View class="gap-2 rounded-lg border border-app-border bg-app-surface-muted/30 p-3">
                <Text class="text-xs font-medium text-app-text">{tt("custom.name")}</Text>
                <Input autoFocus value={presetName()} placeholder={tt("custom.placeholder")} disabled={presets().saving} onChange={(name) => presetName.set(name.slice(0, PRESET_NAME_MAX))} onSubmit={() => void savePreset()} />
                <If when={duplicateName()}>
                  <Text role="alert" class="text-xs text-destructive">{tt("custom.duplicate")}</Text>
                </If>
                <Hint>仅保存版式、字体、颜色与间距，不含个人信息和经历内容。</Hint>
                <View class="flex-row justify-end gap-2">
                  <Button variant="ghost" size="sm" disabled={presets().saving} onPress={closeAdding}>
                    {t("common.cancel")}
                  </Button>
                  <Button variant="primary" size="sm" disabled={presets().saving || !presets().loaded || !presetName().trim() || duplicateName()} onPress={() => void savePreset()}>
                    {presets().saving ? tt("custom.saving") : t("common.save")}
                  </Button>
                </View>
              </View>
            </If>
          </View>
        </Section>
      </View>
    </Scroll>
  );
}
