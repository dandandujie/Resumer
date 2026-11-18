import { effect, type JSX, Text, View, type ViewRef } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import { plainText } from "../../../lib/resume-text";
import { cn } from "../../../lib/utils";
import { useEditorStore } from "../../../stores/editor-store";
import { Button } from "../../../ui/Button";
import { Icon } from "../../../ui/Icon";
import type { SortHandle } from "../../../ui/Sortable";
import { Grip } from "./Lists";
import { FieldScopeContext } from "./scope";

/** 条目的排序与增删：拖柄、上移、下移、在上方插入、删除。 */
export function ItemActions(props: { index: number; count: number; handle?: SortHandle; onMove: (to: number) => void; onInsert: () => void; onRemove: () => void }) {
  return (
    <View class="flex-row items-center gap-0.5">
      {props.handle ? <Grip handle={props.handle} label={t("editor.items.drag")} /> : null}
      <Button variant="ghost" size="icon-xs" icon="arrowUp" label={t("editor.items.moveUp")} disabled={props.index === 0} onPress={() => props.onMove(props.index - 1)} />
      <Button variant="ghost" size="icon-xs" icon="arrowDown" label={t("editor.items.moveDown")} disabled={props.index === props.count - 1} onPress={() => props.onMove(props.index + 1)} />
      <Button variant="ghost" size="icon-xs" icon="plus" label={t("editor.items.insertAbove")} onPress={props.onInsert} />
      <Button variant="ghost" size="icon-xs" icon="x" label={t("editor.items.remove")} onPress={props.onRemove} />
    </View>
  );
}

/**
 * 右栏的条目卡片：标题栏带拖柄 / 序号 / 摘要 / 上下移 / 插入 / 删除，正文可折叠。
 * 同一模块只展开"活动条目"（store.activeItem），其余折叠成一行，长列表也能一眼看清顺序。
 * 没有活动条目时默认展开第一条；正文里任何输入框获得焦点都会把这条设为活动条目。
 */
export function ItemCard(props: {
  sectionId: string;
  itemId: string;
  index: number;
  count: number;
  /** 折叠时标题栏显示的摘要（公司 · 职位 / 学校 / 项目名） */
  title: string;
  subtitle?: string;
  handle: SortHandle;
  children?: JSX.Element;
  onMove: (to: number) => void;
  onInsert: () => void;
  onRemove: () => void;
  /** 活动条目变为这一条时，把卡片滚到可见处。 */
  onReveal?: (node: ViewRef) => void;
}) {
  const activeItem = () => useEditorStore().activeItem;
  const isActive = () => activeItem()?.sectionId === props.sectionId && activeItem()?.itemId === props.itemId;
  const expanded = () => (activeItem()?.sectionId === props.sectionId ? isActive() : props.index === 0);
  const { setActiveItem, setActiveField } = useEditorStore.getState();
  let root: ViewRef | undefined;
  effect(() => {
    if (isActive() && root) props.onReveal?.(root);
  });
  // 正文里的字段开始编辑（报告了活动字段）即把这条设为活动条目。
  effect(() => {
    const field = useEditorStore().activeField;
    if (field?.sectionId === props.sectionId && field.itemId === props.itemId && !isActive()) setActiveItem({ sectionId: props.sectionId, itemId: props.itemId });
  });
  const toggle = () => {
    if (expanded()) setActiveField(null);
    setActiveItem({ sectionId: props.sectionId, itemId: expanded() ? null : props.itemId });
  };
  return (
    <View ref={root} class={cn("rounded-lg border bg-app-surface transition-colors", isActive() ? "border-app-accent/60 shadow-sm" : "border-app-border")}>
      <View class="flex-row items-center gap-1.5 px-2 py-1.5">
        <BaseButton onPress={toggle} accessibilityLabel={plainText(props.title) || t("editor.items.untitled")} class="min-w-0 flex-1 flex-row items-center gap-2">
          <View style={{ transform: [{ rotate: expanded() ? "0deg" : "-90deg" }] }}>
            <Icon name="chevronDown" size={14} color="app-text-muted" />
          </View>
          <Text class="shrink-0 text-[11px] font-medium text-app-text-muted tabular-nums">{`#${props.index + 1}`}</Text>
          <Text class={cn("shrink truncate text-xs", props.title ? "font-medium text-app-text" : "text-app-text-muted")}>
            {plainText(props.title) || t("editor.items.untitled")}
          </Text>
          {props.subtitle ? <Text class="shrink truncate text-[11px] text-app-text-muted">{plainText(props.subtitle)}</Text> : null}
        </BaseButton>
        <ItemActions index={props.index} count={props.count} handle={props.handle} onMove={props.onMove} onInsert={props.onInsert} onRemove={props.onRemove} />
      </View>
      <If when={expanded()}>
        <View class="gap-3 border-t border-app-border p-3">
          <FieldScopeContext.Provider value={{ sectionId: props.sectionId, itemId: props.itemId }}>{props.children}</FieldScopeContext.Provider>
        </View>
      </If>
    </View>
  );
}
