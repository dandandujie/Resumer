import { signal, View } from "nsh";
import { Button as BaseButton, ColorArea, ColorField, ColorPicker, ColorSlider, ColorSwatch } from "nsh/base";
import { cn } from "../lib/utils";
import { Popover } from "./Controls";

const THUMB = "rounded-full border-2 border-white shadow-sm";

/** 取色面板：饱和度/亮度区域、色相条与十六进制输入。onCommit 在一次调整结束时触发。 */
export function ColorPanel(props: { value: string; label: string; onChange: (color: string) => void; onCommit?: () => void }) {
  return (
    <ColorPicker
      value={props.value}
      format="hex"
      onChange={({ formatted }) => props.onChange(formatted.toLowerCase())}
      onChangeEnd={() => props.onCommit?.()}
      class="w-[200px] gap-2"
    >
      <ColorArea accessibilityLabel={props.label} class="h-[120px]" panelClass="rounded-md" thumbClass={`size-4 ${THUMB}`} fillThumb />
      <ColorSlider channel="hue" accessibilityLabel={props.label} class="h-5 justify-center px-2" trackClass="h-2.5 rounded-full" thumbClass={`size-4 ${THUMB}`} fillThumb />
      <View class="flex-row items-center gap-2">
        <ColorSwatch class="size-7 rounded-md border border-app-border" />
        <ColorField
          accessibilityLabel={props.label}
          class="h-7 min-w-0 flex-1 rounded-md border border-app-border bg-app-field px-2 text-xs text-app-text focus:outline-2 focus:outline-app-accent"
        />
      </View>
    </ColorPicker>
  );
}

/** 颜色设置项：显示当前颜色的色块，点按展开取色面板。 */
export function ColorButton(props: { value: string; label: string; class?: string; onChange: (color: string) => void; onCommit?: () => void }) {
  const open = signal(false);
  return (
    <Popover
      open={open()}
      align="end"
      class="p-2"
      onOpenChange={(next) => {
        open.set(next);
        if (!next) props.onCommit?.();
      }}
      trigger={
        <BaseButton accessibilityLabel={props.label} class={cn("h-8 rounded-md border border-app-border bg-app-field p-1 hover:border-app-text-muted", props.class)}>
          <View class="flex-1 rounded-sm" style={{ backgroundColor: props.value }} />
        </BaseButton>
      }
    >
      <ColorPanel value={props.value} label={props.label} onChange={props.onChange} />
    </Popover>
  );
}
