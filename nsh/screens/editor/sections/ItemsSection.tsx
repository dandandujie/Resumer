import { type JSX, View, type ViewRef } from "nsh";
import { t } from "nsh/i18n";
import { useEditorStore } from "../../../stores/editor-store";
import { Button } from "../../../ui/Button";
import { Sortable } from "../../../ui/Sortable";
import { ItemCard } from "../fields/ItemCard";

export const moveItem = <T,>(items: T[], from: number, to: number): T[] => {
  if (to < 0 || to >= items.length) return items;
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};

/** 由条目卡组成的模块（工作、教育、项目、证书、语言、自定义、GitHub）共用的列表：排序、插入、删除与"添加条目"。 */
export function ItemsSection<T extends { id: string }>(props: {
  sectionId: string;
  items: T[];
  create: () => T;
  title: (item: T) => string;
  subtitle?: (item: T) => string | undefined;
  onChange: (items: T[]) => void;
  onReveal?: (node: ViewRef) => void;
  /** 一条的字段；update 合并修改到这一条。 */
  children: (item: () => T, update: (data: Partial<T>) => void) => JSX.Element;
}) {
  const items = () => props.items || [];
  const insertAt = (index: number) => {
    const created = props.create();
    props.onChange([...items().slice(0, index), created, ...items().slice(index)]);
    // 新条目立即成为活动条目：展开、预览高亮、光标可直接进去
    useEditorStore.getState().setActiveItem({ sectionId: props.sectionId, itemId: created.id });
  };
  return (
    <View class="gap-2">
      <Sortable items={items()} itemKey={(item) => item.id} class="gap-2" onMove={(from, to) => props.onChange(moveItem(items(), from, to))}>
        {(item, index, handle) => (
          <ItemCard
            sectionId={props.sectionId}
            itemId={item().id}
            index={index()}
            count={items().length}
            title={props.title(item())}
            subtitle={props.subtitle?.(item())}
            handle={handle}
            onReveal={props.onReveal}
            onMove={(to) => props.onChange(moveItem(items(), index(), to))}
            onInsert={() => insertAt(index())}
            onRemove={() => props.onChange(items().filter((_, i) => i !== index()))}
          >
            {props.children(item, (data) => props.onChange(items().map((current, i) => (i === index() ? { ...current, ...data } : current))))}
          </ItemCard>
        )}
      </Sortable>
      <Button variant="outline" size="sm" icon="plus" class="w-full" onPress={() => insertAt(items().length)}>
        {t("editor.fields.addItem")}
      </Button>
    </View>
  );
}
