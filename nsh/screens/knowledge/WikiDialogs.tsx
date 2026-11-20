import { Scroll, signal, Text, View } from "nsh";
import * as api from "../../lib/api";
import { Button } from "../../ui/Button";
import { Input, Select } from "../../ui/Field";
import { Dialog } from "../../ui/Overlay";
import { TagInput } from "./Tags";

const NAME_LIMIT = 120;
const TITLE_LIMIT = 160;
const DEFAULT_FOLDER = "wiki/guides";
/** 笔记所在的一级目录决定它的类型。 */
const FOLDER_KINDS: Record<string, string> = {
  companies: "company",
  roles: "role",
  concepts: "concept",
  experiences: "experience",
  questions: "question",
  guides: "guide",
  sources: "source",
  market: "market",
  sops: "sop",
  skills: "skill",
};
const message = (cause: unknown) => String((cause as Error)?.message || cause);

/** 新建笔记或文件夹。 */
export function WikiCreateDialog(props: { kind: "note" | "folder"; folder: string; folders: string[]; pages: api.KnowledgePageSummary[]; onClose: () => void; onCreated: (path: string) => Promise<void> }) {
  const note = props.kind === "note";
  const name = signal("");
  const parent = signal(props.folder.startsWith("wiki") ? props.folder : DEFAULT_FOLDER);
  const busy = signal(false);
  const error = signal("");
  const submit = async () => {
    if (!name().trim() || busy()) return;
    busy.set(true);
    error.set("");
    try {
      // 去掉文件系统不接受的字符、结尾的点与空格以及控制字符。
      const safe = [...name().trim().replace(/[<>:"/\\|?*]/g, "-").replace(/[. ]+$/, "")].filter((c) => c.charCodeAt(0) >= 32).join("");
      if (!safe) throw Error("请填写有效名称");
      let path = `${parent()}/${safe}`;
      if (!note) await api.knowledgeCreateFolder(path);
      else {
        let suffix = 1;
        while (props.pages.some((page) => page.path === `${path}.md`)) path = `${parent()}/${safe} ${++suffix}`;
        path += ".md";
        await api.knowledgeCreatePage({ path, title: name().trim(), kind: FOLDER_KINDS[parent().split("/")[1]] || "note", body: `# ${name().trim()}\n\n` });
      }
      await props.onCreated(path);
      props.onClose();
    } catch (cause) {
      error.set(message(cause));
    } finally {
      busy.set(false);
    }
  };
  return (
    <Dialog
      open
      title={note ? "新建笔记" : "新建文件夹"}
      description={note ? "保存在本机 Wiki 中，可继续编辑、链接或交给 AI 整理。" : "文件夹用于归位笔记；标签用于跨目录查找。"}
      closeLabel="取消"
      onClose={() => !busy() && props.onClose()}
      footer={
        <>
          <Button variant="ghost" disabled={busy()} onPress={props.onClose}>
            取消
          </Button>
          <Button testID="wiki-create-confirm" variant="primary" icon={busy() ? "loaderCircle" : undefined} disabled={busy() || !name().trim()} onPress={() => void submit()}>
            {`创建${note ? "笔记" : "文件夹"}`}
          </Button>
        </>
      }
    >
      <View class="gap-2">
        <Text class="text-xs text-app-text">名称</Text>
        <Input testID="wiki-create-name" autoFocus label={note ? "Wiki笔记名称" : "Wiki文件夹名称"} value={name()} disabled={busy()} onChange={(value) => name.set(value.slice(0, NAME_LIMIT))} onSubmit={() => void submit()} />
      </View>
      <View class="gap-2">
        <Text class="text-xs text-app-text">保存位置</Text>
        <Select label="Wiki保存位置" value={parent()} disabled={busy()} options={[...new Set([...props.folders, parent()])].sort().map((path) => ({ value: path, label: path }))} onChange={parent.set} />
      </View>
      <If when={error()}>
        <Text role="alert" class="text-xs text-destructive">
          {error()}
        </Text>
      </If>
    </Dialog>
  );
}

/** 编辑笔记的标题与标签；路径与其它自定义属性保留。 */
export function WikiPropertiesDialog(props: { page: api.KnowledgePageSummary; content: string; suggestions: string[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const title = signal(props.page.title);
  const tags = signal(props.page.tags);
  const busy = signal(false);
  const error = signal("");
  const save = async () => {
    busy.set(true);
    error.set("");
    try {
      await api.knowledgeUpdateProperties(props.page.path, title(), tags(), props.content);
      await props.onSaved();
      props.onClose();
    } catch (cause) {
      error.set(message(cause));
    } finally {
      busy.set(false);
    }
  };
  return (
    <Dialog
      open
      title="编辑笔记属性"
      description="标题和标签会写入 Markdown 属性区；文件路径与其他自定义属性保留。"
      closeLabel="取消"
      onClose={() => !busy() && props.onClose()}
      footer={
        <>
          <Button variant="ghost" disabled={busy()} onPress={props.onClose}>
            取消
          </Button>
          <Button variant="primary" disabled={busy() || !title().trim()} onPress={() => void save()}>
            {busy() ? "正在保存" : "保存属性"}
          </Button>
        </>
      }
    >
      <View class="gap-2">
        <Text class="text-xs text-app-text">标题</Text>
        <Input autoFocus label="Wiki笔记标题" value={title()} disabled={busy()} onChange={(value) => title.set(value.slice(0, TITLE_LIMIT))} />
      </View>
      <View class="gap-2">
        <Text class="text-xs text-app-text">标签</Text>
        <TagInput label="Wiki笔记标签" value={tags()} suggestions={props.suggestions} disabled={busy()} onChange={tags.set} />
      </View>
      <Text class="text-[10px] text-app-text-muted">{props.page.path}</Text>
      <If when={error()}>
        <Text role="alert" class="text-xs text-destructive">
          {error()}
        </Text>
      </If>
    </Dialog>
  );
}

export interface WikiConflict {
  path: string;
  text: string;
  onDisk: string;
  draft: unknown;
}

/** 保存时发现磁盘上的笔记已被别处改过：并排比较后由用户决定保留哪一份。 */
export function WikiConflictDialog(props: { conflict: WikiConflict; onClose: () => void; onResolve: (choice: "disk" | "draft") => Promise<void> }) {
  const busy = signal(false);
  const error = signal("");
  const resolve = async (choice: "disk" | "draft") => {
    busy.set(true);
    error.set("");
    try {
      await props.onResolve(choice);
      props.onClose();
    } catch (cause) {
      error.set(message(cause));
    } finally {
      busy.set(false);
    }
  };
  const versions = [
    { label: "当前磁盘版本", text: props.conflict.onDisk },
    { label: "我的未保存草稿", text: props.conflict.text },
  ];
  return (
    <Dialog
      open
      width={896}
      title="笔记在其他地方更新了"
      description="比较磁盘版本和当前草稿，再决定保留哪一份。当前尚未覆盖文件。"
      closeLabel="继续保留草稿"
      onClose={() => !busy() && props.onClose()}
      footer={
        <>
          <Button variant="ghost" disabled={busy()} onPress={props.onClose}>
            继续保留草稿
          </Button>
          <Button variant="outline" disabled={busy()} onPress={() => void resolve("disk")}>
            使用磁盘版本
          </Button>
          <Button variant="primary" disabled={busy()} onPress={() => void resolve("draft")}>
            保留我的草稿并保存
          </Button>
        </>
      }
    >
      <Text class="text-[10px] text-app-text-muted">{props.conflict.path}</Text>
      <View class="min-h-0 shrink flex-row gap-3">
        <Each of={versions}>
          {(version) => (
            <View class="min-w-0 flex-1 rounded-md border border-app-border p-3">
              <Text class="mb-2 text-xs font-semibold text-app-text">{version().label}</Text>
              <Scroll class="max-h-80">
                <Text class="text-xs leading-6 text-app-text">{version().text}</Text>
              </Scroll>
            </View>
          )}
        </Each>
      </View>
      <If when={error()}>
        <Text role="alert" class="text-xs text-destructive">
          {error()}
        </Text>
      </If>
    </Dialog>
  );
}
