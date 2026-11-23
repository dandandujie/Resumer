import { effect, Scroll, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import * as api from "../../lib/api";
import { Button } from "../../ui/Button";
import { Popover } from "../../ui/Controls";
import { Icon } from "../../ui/Icon";

const KIND_LABEL: Record<api.KnowledgeDraft["kind"], string> = { distill: "素材提炼", wiki: "Wiki 更新", maintenance: "维护检查", answer: "问答沉淀" };

/** 待采纳的知识建议：保存在本机的提炼与 Wiki 更新提案。revision 变化时重新读取。 */
export function KnowledgeDraftMenu(props: { revision: number; onSelect: (draft: api.KnowledgeDraft) => void }) {
  const rows = signal<api.KnowledgeDraft[]>([]);
  const open = signal(false);
  const error = signal("");
  effect(() => {
    props.revision;
    open();
    api.knowledgeDrafts().then(
      (value) => {
        rows.set(value);
        error.set("");
      },
      (cause) => error.set(String(cause)),
    );
  });
  return (
    <Popover
      open={open()}
      onOpenChange={open.set}
      align="end"
      class="w-80 p-2"
      trigger={
        <Button testID="draft-menu" variant="outline" size="sm" icon="inbox" label="待采纳的知识建议">
          {`待采纳${rows().length ? ` · ${rows().length}` : ""}`}
        </Button>
      }
    >
      <View class="px-2 py-1"><Text class="text-[11px] text-app-text-muted">保存在本机的提炼与 Wiki 更新建议</Text></View>
      <Scroll class="max-h-72">
        <Each of={rows()} key={(row) => row.id}>
          {(row) => (
            <BaseButton
              onPress={() => {
                props.onSelect(row());
                open.set(false);
              }}
              class="flex-row items-start gap-2 rounded-md p-2 hover:bg-app-hover focus:bg-app-hover"
            >
              <Icon name="fileText" size={16} color="app-text-muted" />
              <View class="min-w-0 flex-1">
                <Text class="truncate text-xs font-medium text-app-text">{row().payload.title || "知识更新建议"}</Text>
                <Text class="mt-1 text-[10px] text-app-text-muted">{KIND_LABEL[row().kind]}</Text>
              </View>
            </BaseButton>
          )}
        </Each>
        <If when={rows().length === 0}>
          <View class="p-5"><Text class="text-center text-xs text-app-text-muted">没有待处理建议</Text></View>
        </If>
        <If when={error()}>
          <View class="p-2">
            <Text role="alert" class="text-xs text-destructive">
              {error()}
            </Text>
          </View>
        </If>
      </Scroll>
    </Popover>
  );
}
