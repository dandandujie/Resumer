import { cleanup, type JSX, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import { type InlineStyle, MAX_SPAN_SIZE_PT, MIN_SPAN_SIZE_PT, parseParagraph } from "../../../lib/resume-text";
import { CJK_FONTS, type FontSchemeId, LATIN_FONTS, type LatinFontId } from "../../../lib/theme-config";
import { cn } from "../../../lib/utils";
import { Button, tooltip } from "../../../ui/Button";
import { ColorPanel } from "../../../ui/ColorPanel";
import { Popover } from "../../../ui/Controls";
import { Input } from "../../../ui/Field";
import { Icon, type IconName } from "../../../ui/Icon";
import { type FormatTarget, useFormatTarget } from "./format-target";

/** 中文排版常用字号（pt）；zh 文案里带「五号/小四」等名称。 */
const SIZE_OPTIONS_PT = [9, 10, 10.5, 11, 12, 14, 15, 16, 18];
/** 简历里够用的一组颜色：墨色三档 + 常见强调色，深浅都能在白纸上读清。 */
const COLOR_SWATCHES = ["#1c1a17", "#4b5563", "#9ca3af", "#c0392b", "#d9480f", "#b7791f", "#2f855a", "#0f766e", "#1d4ed8", "#1e3a8a", "#6d28d9", "#be185d"];
const CUSTOM_COLOR_FALLBACK = "#c0392b";
const DEFAULT_SIZE_PT = 10.5;
const DEFAULT_LINE_HEIGHT = 1.5;
const FONT_IDS = Object.keys(CJK_FONTS) as FontSchemeId[];
const LATIN_IDS = Object.keys(LATIN_FONTS) as LatinFontId[];
const INLINE_FONTS: Record<string, { screen: string }> = { ...CJK_FONTS, ...LATIN_FONTS };
/** 段落设置的三项：键、取值范围；行距是倍数，其余是 pt。 */
const PARAGRAPH_FIELDS = [
  { label: "paragraphBefore", min: 0, max: 72, fallback: 0 },
  { label: "paragraphAfter", min: 0, max: 72, fallback: 0 },
  { label: "paragraphLine", min: 0.5, max: 4, fallback: DEFAULT_LINE_HEIGHT },
] as const;

const tf = (key: string) => t(`editor.selectionFormat.${key}`);
export const fontLabel = (id: string) => (id in CJK_FONTS ? t(`themeEditor.cjkFont.${id}`) : t(`themeEditor.latinFont.${id}`));

/** 格式栏里的下拉：展开期间目标字段即使失去焦点也保持为格式目标。 */
function Dropdown(props: {
  title: string;
  disabled: boolean;
  class?: string;
  menuClass?: string;
  label: JSX.Element;
  children: (close: () => void) => JSX.Element;
}) {
  const open = signal(false);
  const setOpen = (next: boolean) => {
    if (next === open()) return;
    open.set(next);
    useFormatTarget.getState().hold(next);
  };
  cleanup(() => setOpen(false));
  return (
    <Popover
      open={open() && !props.disabled}
      onOpenChange={setOpen}
      class={cn("max-h-[420px] rounded-xl bg-app-surface shadow-[0_12px_32px_-12px_rgba(28,26,23,0.35)]", props.menuClass)}
      trigger={
        <BaseButton
          disabled={props.disabled}
          accessibilityLabel={props.title}
          tooltip={tooltip(props.title)}
          class={cn(
            "h-7 flex-row items-center gap-1 rounded-md px-2 transition-colors duration-[120ms] hover:bg-app-hover disabled:opacity-40",
            open() ? "bg-app-hover" : "",
            props.class,
          )}
        >
          {props.label}
          <Icon name="chevronDown" size={12} color="app-text-muted" />
        </BaseButton>
      }
    >
      {props.children(() => setOpen(false))}
    </Popover>
  );
}

function MenuRow(props: { active: boolean; children: JSX.Element; onSelect: () => void }) {
  return (
    <BaseButton onPress={props.onSelect} class="flex-row items-center justify-between gap-4 rounded-lg px-2.5 py-1.5 hover:bg-app-surface-muted">
      <View class="flex-row items-baseline gap-2">
        {props.children}
      </View>
      <View style={{ opacity: props.active ? 1 : 0 }}>
        <Icon name="check" size={14} color="app-accent" />
      </View>
    </BaseButton>
  );
}

const menuText = (text: string, fontFamily?: string) => (
  <Text class="text-[13px] text-app-text-secondary" style={{ fontFamily }}>
    {text}
  </Text>
);

function ToolButton(props: { label: string; icon: IconName; pressed?: boolean; disabled: boolean; onPress: () => void }) {
  return (
    <BaseButton
      selected={props.pressed}
      disabled={props.disabled}
      accessibilityLabel={props.label}
      tooltip={tooltip(props.label)}
      onPress={props.onPress}
      class="size-7 items-center justify-center rounded-md transition-colors duration-[120ms] hover:bg-app-hover selected:bg-app-hover disabled:opacity-40"
    >
      <Icon name={props.icon} size={14} color={props.pressed ? "app-text" : "app-text-secondary"} />
    </BaseButton>
  );
}

const Divider = () => <View class="mx-1 h-4 w-px shrink-0 bg-app-border" />;
const Separator = () => <View class="my-1 h-px bg-app-border" />;

/** 一个带范围校验的数值设置：填数、点保存才生效。 */
function NumericSetting(props: { label: string; value: number; min: number; max: number; onApply: (value: number) => void }) {
  const draft = signal(String(props.value));
  const number = () => Number(draft());
  const valid = () => draft().trim() !== "" && Number.isFinite(number()) && number() >= props.min && number() <= props.max;
  const apply = () => valid() && props.onApply(number());
  return (
    <View class="flex-row items-end gap-2 p-2">
      <View class="gap-1">
        <Text class="text-xs text-app-text">{props.label}</Text>
        <Input class="w-24" label={props.label} value={draft()} onChange={draft.set} onSubmit={apply} />
      </View>
      <Button variant="primary" size="sm" disabled={!valid()} onPress={apply}>
        {t("common.save")}
      </Button>
    </View>
  );
}

/**
 * Word 式的文字格式控件：中文字体、字号、粗斜下划线、字色、清除格式。
 * 没有目标字段时整组禁用；有目标时作用于它的选区（没选中文字则作用于接下来输入的字）。
 */
export function FormatControls(props: { target: FormatTarget | null }) {
  const style = (): InlineStyle => props.target?.style ?? {};
  const disabled = () => !props.target;
  /** 应用后把焦点还给正文：选区保持，接着输入或继续设置。 */
  const apply = (patch: InlineStyle, close?: () => void) => {
    props.target?.apply(patch);
    close?.();
    props.target?.focus();
  };
  const toggle = (key: "bold" | "italic" | "underline") => apply({ [key]: style()[key] ? undefined : true });
  const sizeName = (pt: number) => tf(`sizeNames.s${String(pt).replace(".", "_")}`);
  const font = () => style().font;
  const paragraphParts = () => parseParagraph(style().paragraph);

  return (
    <View accessibilityLabel={tf("label")} class="flex-row flex-wrap items-center">
      <Dropdown
        title={tf("font")}
        disabled={disabled()}
        class="w-[120px] justify-between"
        label={
          <Text class="min-w-0 flex-1 truncate text-xs text-app-text-secondary" style={{ fontFamily: font() ? INLINE_FONTS[font()!]?.screen : undefined }}>
            {font() && font()! in INLINE_FONTS ? fontLabel(font()!) : tf("fontDefault")}
          </Text>
        }
      >
        {(close) => (
          <View>
            <MenuRow active={!font()} onSelect={() => apply({ font: undefined }, close)}>
              {menuText(tf("themeDefault"))}
            </MenuRow>
            <Separator />
            <Each of={FONT_IDS}>
              {(id) => (
                <MenuRow active={font() === id()} onSelect={() => apply({ font: id() }, close)}>
                  {menuText(fontLabel(id()), CJK_FONTS[id()].screen)}
                </MenuRow>
              )}
            </Each>
            <Separator />
            <Each of={LATIN_IDS}>
              {(id) => (
                <MenuRow active={font() === id()} onSelect={() => apply({ font: id() }, close)}>
                  {menuText(fontLabel(id()), LATIN_FONTS[id()].screen)}
                </MenuRow>
              )}
            </Each>
          </View>
        )}
      </Dropdown>
      <Dropdown
        title={tf("size")}
        disabled={disabled()}
        class="w-[68px] justify-between"
        label={<Text class="min-w-0 flex-1 truncate text-xs text-app-text-secondary tabular-nums">{String(style().size ?? tf("sizeDefault"))}</Text>}
      >
        {(close) => (
          <View>
            <MenuRow active={!style().size} onSelect={() => apply({ size: undefined }, close)}>
              {menuText(tf("themeDefault"))}
            </MenuRow>
            <Separator />
            <Each of={SIZE_OPTIONS_PT}>
              {(pt) => (
                <MenuRow active={style().size === pt()} onSelect={() => apply({ size: pt() }, close)}>
                  <Text class="w-8 text-[13px] text-app-text-secondary tabular-nums">{String(pt())}</Text>
                  <Text class="text-[11px] text-app-text-muted">{sizeName(pt())}</Text>
                </MenuRow>
              )}
            </Each>
            <NumericSetting
              label={tf("customSize")}
              value={style().size ?? DEFAULT_SIZE_PT}
              min={MIN_SPAN_SIZE_PT}
              max={MAX_SPAN_SIZE_PT}
              onApply={(size) => apply({ size }, close)}
            />
          </View>
        )}
      </Dropdown>
      <Dropdown title={tf("spacing")} disabled={disabled()} label={<Text class="text-xs text-app-text-secondary">{tf("spacing")}</Text>}>
        {(close) => (
          <View>
            <MenuRow active={style().spacing === undefined} onSelect={() => apply({ spacing: undefined }, close)}>
              {menuText(tf("themeDefault"))}
            </MenuRow>
            <NumericSetting label={tf("characterSpacing")} value={style().spacing ?? 0} min={-2} max={10} onApply={(spacing) => apply({ spacing }, close)} />
          </View>
        )}
      </Dropdown>
      <If when={props.target?.paragraph}>
        <Dropdown title={tf("paragraph")} disabled={disabled()} label={<Text class="text-xs text-app-text-secondary">{tf("paragraph")}</Text>}>
          {(close) => (
            <View>
              <MenuRow active={!style().paragraph} onSelect={() => apply({ paragraph: undefined }, close)}>
                {menuText(tf("themeDefault"))}
              </MenuRow>
              <Each of={PARAGRAPH_FIELDS} key={(field) => field.label}>
                {(field, index) => (
                  <NumericSetting
                    label={tf(field().label)}
                    value={paragraphParts()?.[index()] ?? field().fallback}
                    min={field().min}
                    max={field().max}
                    onApply={(value) => {
                      const parts = paragraphParts() ?? [undefined, undefined, undefined];
                      parts[index()] = value;
                      apply({ paragraph: parts.map((part) => part ?? "").join(",") }, close);
                    }}
                  />
                )}
              </Each>
            </View>
          )}
        </Dropdown>
      </If>
      <Divider />
      <ToolButton label={tf("bold")} icon="bold" pressed={!!style().bold} disabled={disabled()} onPress={() => toggle("bold")} />
      <ToolButton label={tf("italic")} icon="italic" pressed={!!style().italic} disabled={disabled()} onPress={() => toggle("italic")} />
      <ToolButton label={tf("underline")} icon="underline" pressed={!!style().underline} disabled={disabled()} onPress={() => toggle("underline")} />
      <Divider />
      <Dropdown
        title={tf("color")}
        disabled={disabled()}
        class="px-1.5"
        menuClass="w-[216px] p-2"
        label={
          <View class="items-center">
            <Text class="text-[13px] leading-none font-semibold text-app-text-secondary">A</Text>
            <View class="mt-0.5 h-[3px] w-3.5 rounded-full bg-app-text" style={style().color ? { backgroundColor: style().color } : undefined} />
          </View>
        }
      >
        {(close) => (
          <View class="gap-2">
            <MenuRow active={!style().color} onSelect={() => apply({ color: undefined }, close)}>
              <View class="size-4 rounded-full border border-app-border bg-app-text" />
              {menuText(tf("themeDefault"))}
            </MenuRow>
            <View class="flex-row flex-wrap gap-1.5 px-1">
              <Each of={COLOR_SWATCHES}>
                {(color) => (
                  <BaseButton
                    accessibilityLabel={color()}
                    tooltip={tooltip(color())}
                    selected={style().color === color()}
                    onPress={() => apply({ color: color() }, close)}
                    class="size-[26px] items-center justify-center rounded-full border-2 border-transparent selected:border-app-accent"
                  >
                    <View class="size-5 rounded-full border border-black/10" style={{ backgroundColor: color() }} />
                  </BaseButton>
                )}
              </Each>
            </View>
            <View class="px-1"><Text class="text-xs text-app-text-secondary">{tf("customColor")}</Text></View>
            <ColorPanel
              label={tf("customColor")}
              value={style().color?.length === 7 ? style().color! : CUSTOM_COLOR_FALLBACK}
              onChange={(color) => props.target?.apply({ color })}
            />
          </View>
        )}
      </Dropdown>
      <ToolButton
        label={tf("clear")}
        icon="eraser"
        disabled={disabled()}
        onPress={() => {
          props.target?.clear();
          props.target?.focus();
        }}
      />
    </View>
  );
}
