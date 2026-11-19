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
import { toast } from "../../ui/Toast";

type TemplatePart = "all" | "header" | "headings" | "body" | "sections";
type UpdateTheme = (updates: Partial<ThemeConfig>, options?: { continuous: boolean }) => void;

const PRESET_NAME_MAX = 40;
const PARTS: [TemplatePart, string][] = [
  ["all", "整体"],
  ["header", "页眉与照片"],
  ["headings", "板块标题"],
  ["body", "正文"],
  ["sections", "模块顺序"],
];
const DENSITIES = [
  { name: "紧凑", fontSize: 13, lineSpacing: 1.2, sectionSpacing: 5 },
  { name: "适中", fontSize: 14, lineSpacing: 1.35, sectionSpacing: 6 },
  { name: "舒展", fontSize: 15, lineSpacing: 1.5, sectionSpacing: 12 },
];
const BODY_FONTS: { fontScheme: FontSchemeId; latinFont: LatinFontId; label: string }[] = [
  { fontScheme: "sourcehan-sans", latinFont: "calibri", label: "清晰无衬线" },
  { fontScheme: "sourcehan-serif", latinFont: "times", label: "正式宋体" },
];
const MARGIN_SIDES = ["top", "right", "bottom", "left"] as const;
const tt = (key: string, values?: Record<string, unknown>) => t(`themeEditor.${key}`, values);

const Hint = (props: { children: string }) => <Text class="text-xs leading-5 text-app-text-muted">{props.children}</Text>;

/** 一组互斥的选项按钮。 */
function Choices<T extends string>(props: { value: T; options: readonly (readonly [T, string])[]; columns?: number; onChange: (value: T) => void }) {
  return (
    <View class={props.columns ? "grid gap-1" : "flex-row flex-wrap gap-1"} style={props.columns ? { gridTemplateColumns: `repeat(${props.columns}, minmax(0, 1fr))` } : undefined}>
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
    <View class={`flex-row overflow-hidden rounded border border-app-border ${props.class ?? "h-28"}`} style={{ backgroundColor: "#ffffff" }}>
      <If when={modern()}>
        <View class="gap-2 p-2" style={{ width: `${theme().sidebarWidth}%`, backgroundColor: theme().sidebarColor }}>
          <View class="size-3 self-center rounded" style={{ backgroundColor: theme().sidebarTextColor, opacity: 0.5 }} />
          {lines(5, theme().sidebarTextColor)}
        </View>
      </If>
      <View class="min-w-0 flex-1 gap-2 p-2">
        <If when={!modern()}>
          <View class="gap-1" style={{ alignItems: theme().headerAlign === "center" ? "center" : "flex-start" }}>
            <View style={{ width: "25%", height: 5, backgroundColor: theme().primaryColor }} />
            <View class="h-px w-full" style={{ backgroundColor: "#e4e4e7" }} />
          </View>
        </If>
        <Each of={[0, 1, 2]}>
          {() => (
            <View class="gap-1">
              <View style={{ height: 4, width: "45%", backgroundColor: theme().primaryColor, borderBottomWidth: 1, borderBottomColor: theme().accentColor }} />
              {lines(3, "#18181b")}
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}

function TemplateLayoutControls(props: { theme: ResolvedTheme; updateTheme: UpdateTheme; endDrag: () => void }) {
  const resume = () => useResumeStore().currentResume!;
  const part = () => useEditorStore().templatePart;
  const theme = () => props.theme;
  const mutate = (change: () => void) => {
    useEditorStore.getState().pushSnapshot(useResumeStore.getState().sections);
    change();
  };
  const move = (id: string, offset: number) =>
    mutate(() => {
      const sections = [...useResumeStore.getState().sections];
      const index = sections.findIndex((s) => s.id === id);
      const next = index + offset;
      if (index < 0 || next < 0 || next >= sections.length) return;
      [sections[index], sections[next]] = [sections[next], sections[index]];
      useResumeStore.getState().reorderSections(sections.map((s, sortOrder) => ({ ...s, sortOrder })));
    });
  const sections = () => useResumeStore().sections;
  const toggleSidebar = (type: string) =>
    props.updateTheme({ sidebarTypes: theme().sidebarTypes.includes(type) ? theme().sidebarTypes.filter((value) => value !== type) : [...theme().sidebarTypes, type] });
  const colorRow = (label: string, value: string, change: (color: string) => void) => (
    <View class="flex-row items-center justify-between">
      <Text class="text-xs text-app-text">{label}</Text>
      <ColorButton class="w-16" label={label} value={value} onChange={change} onCommit={props.endDrag} />
    </View>
  );

  return (
    <View accessibilityLabel="可视化模板设计" class="gap-4 border-b border-app-border pb-5">
      <View class="gap-1">
        <Text class="text-sm font-semibold text-app-text">设计我的模板</Text>
        <Hint>选版式 → 点选要调整的区域 → 保存为我的模板。预览实时更新；窄窗口可切换“预览”查看。内容保持独立。</Hint>
      </View>
      <View class="flex-row gap-2">
        <Each of={["classic", "modern"] as const}>
          {(template) => (
            <BaseButton
              selected={resume().template === template()}
              onPress={() => mutate(() => useResumeStore.getState().setTemplate(template()))}
              class="min-w-0 flex-1 gap-1 rounded-(--radius-control) border border-app-border bg-app-control p-2 transition-colors hover:bg-app-hover/40 selected:border-transparent selected:bg-app-accent-soft"
            >
              <TemplateMiniature template={template()} theme={theme()} />
              <Text class="text-center text-xs font-medium text-app-text-secondary">{template() === "classic" ? "单栏 · 清晰直读" : "双栏 · 侧栏摘要"}</Text>
            </BaseButton>
          )}
        </Each>
      </View>
      <Choices value={part()} options={PARTS} onChange={(templatePart) => useEditorStore.setState({ templatePart })} />
      <View class="gap-3 rounded-lg border border-app-border bg-app-field p-3">
        <If when={part() === "all"}>
          <Hint>先选舒适的密度，也可以在预览中点选姓名、标题或正文继续调整。</Hint>
          <View class="grid grid-cols-3 gap-1">
            <Each of={DENSITIES} key={(density) => density.name}>
              {(density) => (
                <Button size="sm" variant="outline" onPress={() => props.updateTheme({ fontSize: density().fontSize, lineSpacing: density().lineSpacing, sectionSpacing: density().sectionSpacing })}>
                  {density().name}
                </Button>
              )}
            </Each>
          </View>
          <If when={resume().template === "modern"}>
            <Text class="text-xs text-app-text">{`侧栏宽度 · ${theme().sidebarWidth}%`}</Text>
            <Slider label="侧栏宽度" min={25} max={45} step={1} value={theme().sidebarWidth} onChange={(sidebarWidth) => props.updateTheme({ sidebarWidth }, { continuous: true })} onCommit={props.endDrag} />
            {colorRow("侧栏颜色", theme().sidebarColor, (sidebarColor) => props.updateTheme({ sidebarColor }, { continuous: true }))}
          </If>
        </If>
        <If when={part() === "header"}>
          <Text class="text-xs font-medium text-app-text">姓名与联系方式</Text>
          <Choices value={theme().headerAlign} options={[["center", "居中"], ["left", "左对齐"]] as const} onChange={(headerAlign) => props.updateTheme({ headerAlign })} />
          <Text class="text-xs font-medium text-app-text">{`照片位置${resume().template === "modern" ? "（双栏在侧栏显示）" : ""}`}</Text>
          <Choices
            value={theme().photoPosition}
            options={([["left", "显示在左侧"], ["right", "显示在右侧"], ["hidden", "隐藏照片"]] as const).filter(([value]) => resume().template !== "modern" || value !== "right")}
            onChange={(photoPosition) => props.updateTheme({ photoPosition })}
          />
        </If>
        <If when={part() === "headings"}>
          <Choices columns={3} value={theme().headingStyle} options={[["underline", "下划线"], ["plain", "纯文字"], ["filled", "色块"]] as const} onChange={(headingStyle) => props.updateTheme({ headingStyle })} />
          {colorRow("标题与分隔线颜色", theme().primaryColor, (color) => props.updateTheme({ primaryColor: color, accentColor: color }, { continuous: true }))}
        </If>
        <If when={part() === "body"}>
          <View class="flex-row flex-wrap gap-1">
            <Each of={BODY_FONTS} key={(font) => font.fontScheme}>
              {(font) => (
                <Button size="sm" variant={theme().fontScheme === font().fontScheme ? "selected" : "outline"} onPress={() => props.updateTheme({ fontScheme: font().fontScheme, latinFont: font().latinFont })}>
                  {font().label}
                </Button>
              )}
            </Each>
          </View>
          <Text class="text-xs text-app-text">{`正文字号 · ${theme().fontSize}px`}</Text>
          <Slider label="快速正文字号" min={10} max={20} step={0.5} value={theme().fontSize} onChange={(fontSize) => props.updateTheme({ fontSize }, { continuous: true })} onCommit={props.endDrag} />
        </If>
        <If when={part() === "sections"}>
          <Hint>用上下箭头调整阅读顺序。双栏可选择模块所在栏；同类型模块共用栏目设置。</Hint>
          <Each of={sections().filter((s) => s.type !== "personal_info")} key={(section) => section.id}>
            {(section) => (
              <View class="flex-row items-center gap-1">
                <Text class="min-w-0 flex-1 truncate text-xs text-app-text">{section().title}</Text>
                <If when={resume().template === "modern"}>
                  <Button size="sm" variant="outline" onPress={() => toggleSidebar(section().type)}>
                    {theme().sidebarTypes.includes(section().type) ? "侧栏" : "主栏"}
                  </Button>
                </If>
                <Button size="icon-xs" variant="ghost" icon="arrowUp" label={`上移${section().title}`} disabled={sections().indexOf(section()) <= 1} onPress={() => move(section().id, -1)} />
                <Button size="icon-xs" variant="ghost" icon="arrowDown" label={`下移${section().title}`} disabled={sections().indexOf(section()) === sections().length - 1} onPress={() => move(section().id, 1)} />
              </View>
            )}
          </Each>
        </If>
      </View>
    </View>
  );
}

/** 「排版」页签：版式与模板、我的预设，以及折叠起来的精细调整。 */
export function StylePane() {
  const presets = () => useThemePresetsStore();
  void useThemePresetsStore.getState().load();
  const resume = () => useResumeStore().currentResume;
  const theme = () => resolveTheme(resume()?.themeConfig);
  const addingPreset = signal(false);
  const presetName = signal("");
  const fineOpen = signal(false);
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
  const setMargin = (side: (typeof MARGIN_SIDES)[number], value: number) => {
    if (Number.isFinite(value)) updateTheme({ margin: { ...theme().margin, [side]: Math.max(0, Math.min(MAX_PAGE_MARGIN_MM, value)) } });
  };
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
  const control = (label: () => string, content: JSX.Element) => (
    <View class="gap-3 border-b border-app-border pb-5">
      <Text class="text-sm font-semibold text-app-text">{label()}</Text>
      {content}
    </View>
  );
  const labelled = (label: string, content: JSX.Element) => (
    <View class="gap-1">
      <Text class="text-xs text-app-text-muted">{label}</Text>
      {content}
    </View>
  );

  return (
    <Scroll class="min-h-0 flex-1" accessibilityLabel={tt("title")}>
      <View class="gap-5 p-5">
        <Hint>{tt("panelHint")}</Hint>
        <If when={resume()}>
          <TemplateLayoutControls theme={theme()} updateTheme={updateTheme} endDrag={endDrag} />
        </If>
        {control(
          () => "我的模板与排版预设",
          <View class="gap-3">
            <Button variant={activePreset() === "standard" ? "selected" : "outline"} trailingIcon={activePreset() === "standard" ? "check" : undefined} class="w-full justify-between" onPress={() => updateTheme(THEME_PRESETS.standard)}>
              {tt("preset.standard")}
            </Button>
            <Each of={presets().presets} key={(preset) => preset.id}>
              {(preset) => (
                <View class="flex-row items-center gap-2">
                  <BaseButton
                    selected={!!resume() && templateMatches({ ...resume()!, sections: useResumeStore().sections }, preset())}
                    accessibilityLabel={preset().name}
                    onPress={() => applyPreset(preset())}
                    class="min-w-0 flex-1 flex-row items-center gap-2 rounded-(--radius-control) border border-app-border bg-app-control px-4 py-2 transition-colors hover:bg-app-hover/40 selected:border-transparent selected:bg-app-accent-soft"
                  >
                    <View class="w-12 shrink-0">
                      <TemplateMiniature class="h-14" template={preset().template || resume()?.template} theme={preset().theme} />
                    </View>
                    <Text class="min-w-0 flex-1 truncate text-xs font-medium text-app-text-secondary">{preset().name}</Text>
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
                <Button variant="outline" icon="plus" class="w-full" disabled={!presets().loaded || presets().saving} onPress={() => addingPreset.set(true)}>
                  保存为我的模板
                </Button>
              }
            >
              <View class="gap-2 rounded-lg border border-app-border bg-app-surface-muted/30 p-3">
                <Text class="text-sm text-app-text">{tt("custom.name")}</Text>
                <Input autoFocus value={presetName()} placeholder={tt("custom.placeholder")} disabled={presets().saving} onChange={(name) => presetName.set(name.slice(0, PRESET_NAME_MAX))} onSubmit={() => void savePreset()} />
                <If when={duplicateName()}>
                  <Text role="alert" class="text-xs text-destructive">{tt("custom.duplicate")}</Text>
                </If>
                <Hint>保存版式、字体、颜色、间距和模块顺序，不保存姓名、照片及经历内容。</Hint>
                <View class="flex-row justify-end gap-2">
                  <Button variant="ghost" disabled={presets().saving} onPress={closeAdding}>
                    {t("common.cancel")}
                  </Button>
                  <Button variant="primary" disabled={presets().saving || !presets().loaded || !presetName().trim() || duplicateName()} onPress={() => void savePreset()}>
                    {presets().saving ? tt("custom.saving") : t("common.save")}
                  </Button>
                </View>
              </View>
            </If>
          </View>,
        )}
        <BaseButton onPress={() => fineOpen.update((open) => !open)} accessibilityLabel="精细调整（字体、页边距与更多）" class="flex-row items-center gap-1.5">
          <Text class="text-xs text-app-text-muted">{fineOpen() ? "▾" : "▸"}</Text>
          <Text class="text-sm font-semibold text-app-text">精细调整（字体、页边距与更多）</Text>
        </BaseButton>
        <If when={fineOpen()}>
          <View class="gap-5">
            {control(
              () => `${tt("fontFamily")} · ${tt(`cjkFont.${theme().fontScheme}`)} + ${tt(`latinFont.${theme().latinFont}`)}`,
              <View class="gap-2">
                {labelled(
                  tt("cjkFont.label"),
                  <Select
                    label={tt("cjkFont.label")}
                    value={theme().fontScheme}
                    options={(Object.keys(CJK_FONTS) as FontSchemeId[]).map((id) => ({ value: id, label: tt(`cjkFont.${id}`) }))}
                    // 换中文字体时把西文字体换成它的默认搭配；用户随后仍可单独改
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
                <Text class="text-[11px] leading-snug text-app-text-muted">{tt("fontHint")}</Text>
              </View>,
            )}
            {control(
              () => `${tt("fontSizeLabel")} · ${fontSizeLabel()}`,
              <View class="gap-3">
                <View class="grid grid-cols-2 gap-1.5">
                  <Each of={FONT_SIZE_STEPS} key={(step) => step.key}>
                    {(step) => (
                      <Button variant={theme().fontSize === step().px ? "selected" : "outline"} size="sm" onPress={() => updateTheme({ fontSize: step().px })}>
                        {tt(`fontSizeStep.${step().key}`)}
                      </Button>
                    )}
                  </Each>
                </View>
                <Slider label={tt("fontSizeLabel")} min={MIN_THEME_FONT_SIZE} max={MAX_THEME_FONT_SIZE} step={0.5} value={theme().fontSize} onChange={(fontSize) => updateTheme({ fontSize }, { continuous: true })} onCommit={endDrag} />
              </View>,
            )}
            {control(
              () => `${tt("lineSpacing")} · ${theme().lineSpacing.toFixed(2)}`,
              <Slider label={tt("lineSpacing")} min={1} max={2} step={0.05} value={theme().lineSpacing} onChange={(lineSpacing) => updateTheme({ lineSpacing }, { continuous: true })} onCommit={endDrag} />,
            )}
            {control(
              () => `${tt("sectionSpacing")} · ${theme().sectionSpacing}px`,
              <Slider label={tt("sectionSpacing")} min={0} max={24} step={1} value={theme().sectionSpacing} onChange={(sectionSpacing) => updateTheme({ sectionSpacing }, { continuous: true })} onCommit={endDrag} />,
            )}
            {control(
              () => `${tt("pageMargin")} (mm)`,
              <View class="flex-row gap-1">
                <Each of={MARGIN_SIDES}>
                  {(side) => (
                    <View class="min-w-0 flex-1 items-center gap-1">
                      <Text class="text-[10px] text-app-text-muted">{tt(`margin.${side()}`)}</Text>
                      <Input label={tt(`margin.${side()}`)} value={String(theme().margin[side()])} onChange={(value) => setMargin(side(), Number(value))} />
                    </View>
                  )}
                </Each>
              </View>,
            )}
            {control(
              () => tt("headingStyle"),
              <Select
                label={tt("headingStyle")}
                value={theme().headingStyle}
                options={[
                  { value: "underline", label: tt("headingUnderline") },
                  { value: "plain", label: tt("headingPlain") },
                  { value: "filled", label: tt("headingFilled") },
                ]}
                onChange={(headingStyle) => updateTheme({ headingStyle })}
              />,
            )}
            {control(
              () => tt("dateStyle"),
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
            {control(
              () => tt("colors"),
              <View class="grid grid-cols-2 gap-2">
                {labelled(
                  tt("titleColor"),
                  // 标题色与分隔线色对用户是同一个概念，一起改；不再出现蓝标题配黑线。
                  <ColorButton label={tt("titleColor")} value={theme().primaryColor} onChange={(color) => updateTheme({ primaryColor: color, accentColor: color }, { continuous: true })} onCommit={endDrag} />,
                )}
                {labelled(
                  tt("bodyColor"),
                  <ColorButton label={tt("bodyColor")} value={theme().bodyColor} onChange={(bodyColor) => updateTheme({ bodyColor }, { continuous: true })} onCommit={endDrag} />,
                )}
              </View>,
            )}
            <Button variant="ghost" size="sm" icon="rotateCcw" class="self-start" onPress={() => updateTheme(DEFAULT_THEME)}>
              {tt("reset")}
            </Button>
          </View>
        </If>
      </View>
    </Scroll>
  );
}
