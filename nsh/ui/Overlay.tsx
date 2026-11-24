import { effect, type JSX, signal, Text, View, windowSize } from "nsh";
import { Button as BaseButton, Dialog as BaseDialog, Menu as BaseMenu, MenuItem as BaseMenuItem, MenuSeparator as BaseMenuSeparator } from "nsh/base";
import { cn } from "../lib/utils";
import { Button } from "./Button";
import { type ColorToken, Icon, type IconName } from "./Icon";
import { dialogEnter, FEEDBACK, POPUP_ENTER } from "./Motion";

/** 对话框与窗口上下边缘的最小总留白。 */
const WINDOW_MARGIN = 40;

/** 分区留白的对话框（导出、翻译、生成、JD 等）：标题、内容、底部操作各自带留白，底部操作上 12、下 20；内容区的上下留白（16 或 20）由内容自己给。 */
export const SECTIONED_DIALOG = { class: "gap-0 pb-5", footerClass: "pt-3" };
/** 同为分区留白，但底部操作紧跟表单：与表单各项同为 16 间距（即内容区的下留白），其下留 16。 */
export const FORM_DIALOG = { class: "gap-0 pb-4", footerClass: "" };
/** 同为分区留白，没有底部操作：下方留白全由内容给出。 */
export const BARE_DIALOG = { class: "gap-0 pb-0", footerClass: "" };

/** 居中对话框：标题、可选说明、内容与底部操作。Esc、遮罩与右上角关闭都会触发 onClose。 */
export function Dialog(props: {
  open: boolean;
  title: string;
  /** 标题后的补充说明（所属对象的名称），次要色、常规字重。 */
  titleNote?: string;
  description?: string;
  /** 内容宽度上限，默认 512（原 sm:max-w-lg）。 */
  width?: number;
  closeLabel: string;
  /** 标题前的图标。 */
  icon?: IconName;
  /** 内容区自带分区与留白（工作区式的大对话框）：外层不加内边距与间距。 */
  flush?: boolean;
  /** 确认框：标题与说明用更大的字号，不显示右上角关闭。 */
  alert?: boolean;
  /** 固定高度（上限仍受窗口约束）。 */
  height?: number;
  /** 高度上限，默认只受窗口约束。 */
  maxHeight?: number;
  /** 外层的留白与间距，覆盖默认值。 */
  class?: string;
  /** 标题区的留白与底色，覆盖默认值。 */
  headerClass?: string;
  footerClass?: string;
  children?: JSX.Element;
  footer?: JSX.Element;
  onClose: () => void;
}) {
  const limit = () => Math.min(props.maxHeight ?? Infinity, windowSize().height - WINDOW_MARGIN);
  // 进入：面板淡入并上移 3px、遮罩淡入；关闭立即消失，不等退场。
  const enter = dialogEnter();
  effect(() => {
    if (props.open) enter.play();
  });
  return (
    <BaseDialog
      open={props.open}
      animation="none"
      onOpenChange={({ open }) => !open && props.onClose()}
      backdropClass="bg-black/50"
      backdropStyle={enter.veil}
      class={cn("m-auto w-full overflow-hidden rounded-xl border border-app-border bg-app-bg shadow-[0_16px_64px_#00000026]", props.flush ? "" : "gap-4 p-6", props.class)}
      style={{
        maxWidth: props.width ?? 512,
        maxHeight: limit(),
        height: props.height ? Math.min(props.height, limit()) : undefined,
        ...enter.panel,
      }}
    >
      <View class={cn("gap-2 pr-6", props.flush ? "shrink-0 border-b border-app-border px-5 py-3 pr-12" : "", props.headerClass)}>
        <View class="flex-row items-center gap-2">
          {props.icon ? <Icon name={props.icon} size={20} color={props.flush ? "app-text" : "app-accent"} /> : null}
          <Text class={cn("min-w-0 shrink truncate font-semibold tracking-[-0.3px] text-app-text", props.alert ? "text-lg" : "text-base leading-none")}>
            {props.title}
            {props.titleNote ? <Text class="font-normal text-app-text-muted">{`  · ${props.titleNote}`}</Text> : null}
          </Text>
        </View>
        {props.description ? <Text class={cn("leading-[1.6] text-app-text-muted", props.alert ? "text-sm" : "text-xs")}>{props.description}</Text> : null}
      </View>
      {props.children}
      {props.footer ? <View class={cn("flex-row justify-end gap-2", props.footerClass)}>{props.footer}</View> : null}
      {props.alert ? null : (
        <BaseButton
          accessibilityLabel={props.closeLabel}
          onPress={props.onClose}
          class={`absolute top-4 right-4 rounded-xs opacity-70 hover:opacity-100 focus:outline-2 focus:outline-offset-[3px] focus:outline-app-accent ${FEEDBACK}`}
        >
          <Icon name="x" size={16} color="app-text" />
        </BaseButton>
      )}
    </BaseDialog>
  );
}

interface ConfirmOptions {
  title: string;
  description?: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
}
const pending = signal<(ConfirmOptions & { resolve: (confirmed: boolean) => void }) | null>(null);

/** 需要用户明确选择的确认：返回是否确认。危险动作的按钮保留明确文字。 */
export function confirm(options: ConfirmOptions) {
  pending()?.resolve(false);
  return new Promise<boolean>((resolve) => pending.set({ ...options, resolve }));
}

/** confirm() 的显示位置。整个应用放一个。 */
export function ConfirmHost() {
  const answer = (confirmed: boolean) => {
    pending()?.resolve(confirmed);
    pending.set(null);
  };
  return (
    <Dialog
      alert
      open={!!pending()}
      title={pending()?.title ?? ""}
      description={pending()?.description}
      closeLabel={pending()?.cancelLabel ?? ""}
      onClose={() => answer(false)}
      footer={
        <>
          <Button variant="outline" onPress={() => answer(false)}>
            {pending()?.cancelLabel}
          </Button>
          <Button testID="confirm" variant={pending()?.destructive ? "destructive" : "primary"} onPress={() => answer(true)}>
            {pending()?.confirmLabel}
          </Button>
        </>
      }
    />
  );
}

export interface MenuAction {
  label: string;
  /** 标签下的一行说明。 */
  description?: string;
  icon?: IconName;
  /** 与上一项之间加分隔线。 */
  separated?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

/** 下拉菜单：触发器由调用方给出，菜单项为图标加文字。wideIcons 把图标与文字的间距从 8 加到 16（原界面这些菜单的图标另带右边距）。 */
export function Menu(props: { trigger: JSX.Element; items: MenuAction[]; align?: "start" | "end"; hint?: string; wideIcons?: boolean; class?: string }) {
  const tone = (item: MenuAction): ColorToken => (item.destructive ? "destructive" : "app-text-secondary");
  return (
    <BaseMenu
      trigger={props.trigger}
      align={props.align ?? "end"}
      offset={4}
      margin={12}
      popupClass={cn("max-w-[360px] min-w-32 rounded-xl border border-app-border bg-app-surface p-[5px] shadow-[0_8px_28px_#00000014]", POPUP_ENTER.class, props.class)}
      popupStartingClass={POPUP_ENTER.starting}
    >
      {props.hint ? <View class="px-2 py-1.5"><Text class="text-[11px] text-app-text-muted">{props.hint}</Text></View> : null}
      <Each of={props.items} key={(item) => item.label}>
        {(item) => (
          <>
          {item().separated ? <BaseMenuSeparator class="my-1 h-px bg-app-border" /> : null}
          <BaseMenuItem
            disabled={item().disabled}
            onSelect={item().onSelect}
            class={cn("min-h-[34px] flex-row items-center rounded-[7px] px-2 disabled:opacity-40", props.wideIcons ? "gap-4" : "gap-2", item().destructive ? "focus:bg-destructive/9" : "focus:bg-app-hover")}
          >
            {item().icon ? <Icon name={item().icon!} size={16} color={tone(item())} /> : null}
            <View class="min-w-0 shrink py-1">
              <Text class={`text-xs leading-[1.5] text-${tone(item())}`}>{item().label}</Text>
              {item().description ? <Text class="text-[10px] leading-[1.5] text-app-text-muted">{item().description}</Text> : null}
            </View>
          </BaseMenuItem>
          </>
        )}
      </Each>
    </BaseMenu>
  );
}

/** 加载占位块。 */
export function Skeleton(props: { class?: string }) {
  return <View class={cn("animate-pulse rounded-md bg-app-hover motion-reduce:animate-none", props.class)} />;
}

/** 空状态的版式：内容居中，至少 200 高，四周留白 28（原 .app-empty）；其中的图标用强调色。 */
export const EMPTY_STATE = "min-h-[200px] items-center justify-center gap-2.5 p-7";

/** 内容面板：白色面、细边线、14px 圆角。 */
export function Panel(props: { class?: string; children?: JSX.Element }) {
  return <View class={cn("rounded-(--radius-panel) border border-app-border/60 bg-app-surface p-5", props.class)}>{props.children}</View>;
}

export { Button };
