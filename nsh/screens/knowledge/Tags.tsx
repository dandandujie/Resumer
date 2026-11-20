import { Scroll, signal, Text, View } from "nsh";
import { Button as BaseButton, Input as BaseInput } from "nsh/base";
import { EMPTY_TAG_FILTER, normalizeTags, type TagFilterState } from "../../lib/knowledge-tags";
import { Button, Segments } from "../../ui/Button";
import { Popover } from "../../ui/Controls";
import { Input } from "../../ui/Field";
import { Icon } from "../../ui/Icon";

const TAG_LIMIT = 50;
const TAG_LENGTH = 80;
const SUGGESTION_LIMIT = 8;
const same = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

/** 标签输入：回车或逗号添加，退格删除最后一个；聚焦时给出已有标签作建议。 */
export function TagInput(props: { value: string[]; suggestions?: string[]; disabled?: boolean; label?: string; onChange: (tags: string[]) => void }) {
  const input = signal("");
  const focused = signal(false);
  const add = (text: string) => {
    const tags = normalizeTags([...props.value, ...text.split(/[,，;；\n]+/)]);
    if (tags.some((tag) => tag.length > TAG_LENGTH) || tags.length > TAG_LIMIT) return;
    props.onChange(tags);
    input.set("");
  };
  const options = () =>
    (props.suggestions ?? []).filter((tag) => !props.value.some((value) => same(value, tag)) && tag.toLocaleLowerCase().includes(input().toLocaleLowerCase())).slice(0, SUGGESTION_LIMIT);
  const change = (value: string) => {
    // 输入分隔符即提交，与回车等效。
    if (/[,，;；]$/.test(value)) add(value);
    else input.set(value.slice(0, TAG_LENGTH));
  };
  return (
    <View testID="tag-input" class="gap-1.5">
      <View class="min-h-10 flex-row flex-wrap items-center gap-1.5 rounded-md border border-app-border bg-app-field p-2 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-app-accent">
        <Each of={props.value} key={(tag) => tag.toLocaleLowerCase()}>
          {(tag) => (
            <View class="max-w-full flex-row items-center gap-1 rounded bg-app-accent-soft py-0.5 pr-0.5 pl-1.5">
              <Icon name="hash" size={10} color="app-accent" />
              <Text class="shrink truncate text-[11px] text-app-accent">{tag()}</Text>
              <BaseButton disabled={props.disabled} accessibilityLabel={`移除标签 ${tag()}`} onPress={() => props.onChange(props.value.filter((value) => value !== tag()))} class="rounded p-0.5 hover:bg-app-hover disabled:opacity-40">
                <Icon name="x" size={12} color="app-accent" />
              </BaseButton>
            </View>
          )}
        </Each>
        <BaseInput
          accessibilityLabel={props.label ?? "资料集标签"}
          disabled={props.disabled || props.value.length >= TAG_LIMIT}
          value={input()}
          placeholder={props.value.length ? "添加标签…" : "输入标签，按 Enter 添加"}
          submitBehavior="submit"
          onChange={({ value }) => change(value)}
          onSubmit={() => add(input())}
          onFocus={() => focused.set(true)}
          onBlur={() => {
            if (input().trim()) add(input());
            focused.set(false);
          }}
          onKeyPress={({ key }) => key === "Backspace" && !input() && props.value.length > 0 && props.onChange(props.value.slice(0, -1))}
          class="h-6 min-w-28 flex-1 text-xs text-app-text placeholder:text-app-text-muted disabled:opacity-50"
        />
      </View>
      <If when={focused() && options().length > 0}>
        <View accessibilityLabel="已有标签建议" class="flex-row flex-wrap gap-1 rounded-md border border-app-border bg-app-surface p-1.5 shadow-md">
          <Each of={options()}>
            {(tag) => (
              <BaseButton onPress={() => add(tag())} class="max-w-full flex-row items-center gap-1 rounded px-2 py-1 hover:bg-app-hover focus:bg-app-accent-soft">
                <Icon name="plus" size={10} color="app-text-muted" />
                <Text class="shrink truncate text-[11px] text-app-text-muted">{tag()}</Text>
              </BaseButton>
            )}
          </Each>
        </View>
      </If>
    </View>
  );
}

/** 多选项的一行：勾选框、名称与数量。 */
export function FilterOption(props: { checked: boolean; label: string; count?: number; onPress: () => void }) {
  return (
    <BaseButton selected={props.checked} accessibilityLabel={props.label} onPress={props.onPress} class="min-h-[30px] flex-row items-center gap-2 rounded-md px-2 hover:bg-app-hover focus:bg-app-hover">
      <View class={`size-3.5 items-center justify-center rounded-[3px] border ${props.checked ? "border-app-accent bg-app-accent" : "border-app-border"}`}>
        {props.checked ? <Icon name="check" size={12} color="app-inverse" /> : null}
      </View>
      <Text class="min-w-0 flex-1 truncate text-xs text-app-text">{props.label}</Text>
      {props.count === undefined ? null : <Text class="shrink-0 text-xs text-app-text-muted">{String(props.count)}</Text>}
    </BaseButton>
  );
}

/** 按标签筛选：可多选，选择“全部匹配”或“任一匹配”；生效的筛选在收起后仍以标签条显示。 */
export function TagFilter(props: { items: { name: string; count: number }[]; total: number; untaggedCount: number; unit?: string; value: TagFilterState; onChange: (filter: TagFilterState) => void }) {
  const open = signal(false);
  const query = signal("");
  const filtered = () => props.items.filter((item) => item.name.toLocaleLowerCase().includes(query().toLocaleLowerCase()));
  const selected = (name: string) => props.value.tags.some((tag) => same(tag, name));
  const active = () => props.value.tags.length > 0 || props.value.untagged;
  const toggle = (name: string) => props.onChange({ ...props.value, untagged: false, tags: selected(name) ? props.value.tags.filter((tag) => !same(tag, name)) : [...props.value.tags, name] });
  return (
    <View testID="tag-filter" class="gap-2">
      <View class="flex-row items-center justify-between">
        <Text class="text-[10px] text-app-text-muted">{`标签 · ${props.items.length}`}</Text>
        <If when={active()}>
          <BaseButton onPress={() => props.onChange({ ...EMPTY_TAG_FILTER })} class="focus:outline-2 focus:outline-app-accent">
            <Text class="text-[10px] font-medium text-app-accent">清除筛选</Text>
          </BaseButton>
        </If>
      </View>
      <Popover
        open={open()}
        onOpenChange={(value) => {
          open.set(value);
          if (!value) query.set("");
        }}
        class="w-[290px] p-2"
        trigger={
          <Button variant="outline" size="sm" icon="hash" trailingIcon="chevronDown" label="按标签筛选" class="w-full justify-between">
            {`${props.value.untagged ? "未打标签" : props.value.tags.length ? `已选 ${props.value.tags.length} 个标签` : `全部${props.unit ?? "资料集"}`} · 共 ${props.total}`}
          </Button>
        }
      >
        <Input autoFocus icon="search" label="查找标签" placeholder="查找标签…" value={query()} onChange={query.set} />
        <View class="my-2 flex-row items-center justify-between border-b border-app-border pb-2">
          <Text class="text-[10px] text-app-text-muted">多选时</Text>
          <Segments
            label="多选时"
            value={props.value.match}
            options={[
              { value: "all", label: "全部匹配" },
              { value: "any", label: "任一匹配" },
            ]}
            onChange={(match) => props.onChange({ ...props.value, match })}
          />
        </View>
        <Scroll accessibilityLabel="筛选标签" class="max-h-60">
          <If when={!query()}>
            <FilterOption checked={props.value.untagged} label="未打标签" count={props.untaggedCount} onPress={() => props.onChange({ ...props.value, tags: [], untagged: !props.value.untagged })} />
          </If>
          <Each of={filtered()} key={(item) => item.name}>
            {(item) => <FilterOption checked={selected(item().name)} label={item().name} count={item().count} onPress={() => toggle(item().name)} />}
          </Each>
          <If when={filtered().length === 0}>
            <Text class="py-5 text-center text-xs text-app-text-muted">没有匹配标签</Text>
          </If>
        </Scroll>
        <View class="mt-2 flex-row items-center justify-between border-t border-app-border pt-2">
          <Text class="text-[10px] text-app-text-muted">{`已选 ${props.value.tags.length} 个 · ${props.value.match === "all" ? "需同时包含" : "包含任意一个"}`}</Text>
          <Button variant="ghost" size="xs" onPress={() => open.set(false)}>
            完成
          </Button>
        </View>
      </Popover>
      <If when={active()}>
        <View class="flex-row flex-wrap gap-1">
          <Each of={props.value.untagged ? ["未打标签"] : props.value.tags}>
            {(tag) => (
              <BaseButton
                accessibilityLabel={`取消筛选 ${tag()}`}
                onPress={() => props.onChange({ ...props.value, untagged: false, tags: props.value.tags.filter((value) => value !== tag()) })}
                class="max-w-full flex-row items-center gap-1 rounded bg-app-accent-soft px-1.5 py-1"
              >
                <Text class="max-w-40 truncate text-[10px] text-app-accent">{tag()}</Text>
                <Icon name="x" size={10} color="app-accent" />
              </BaseButton>
            )}
          </Each>
        </View>
      </If>
    </View>
  );
}
