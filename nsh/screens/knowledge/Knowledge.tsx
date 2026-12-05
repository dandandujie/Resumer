import { signal, View } from "nsh";
import * as api from "../../lib/api";
import { Button, Segments } from "../../ui/Button";
import { Eyebrow, PageDescription, PageTitle } from "../../ui/Page";
import { PracticeReviewBoard } from "../practice/Reviews";
import { AudioWorkbench } from "./AudioWorkbench";
import { Library, type LibraryKind } from "./Library";
import { SagWorkspace } from "./SagWorkspace";

type KnowledgeView = "sag" | "library" | "review";

/**
 * 知识库（SAG-Wiki 架构）：
 * - SAG 知识库：直接挂载本地文件夹，零 LLM 预编译极速索引，支持 @ 指定文件引用问答与精确行号溯源
 * - 资料与技能：保留按主题归档的原始资料集、录音转写与 Skill 技能管理
 * - 待复习：保留面试练习复盘的待补清单
 */
export function Knowledge() {
  const view = signal<KnowledgeView>("sag");
  const kind = signal<LibraryKind>("document");
  const hasCollections = signal(false);
  const createRequest = signal(0);
  const audio = signal<api.LibraryAsset | null>(null);
  const revision = signal(0);
  const bump = () => revision.update((value) => value + 1);

  return (
    <View testID="knowledge" class="min-h-0 flex-1 px-6 pt-3.5 pb-[22px]">
      <View class="mb-4 shrink-0 flex-row flex-wrap items-end justify-between gap-3.5">
        <View>
          <Eyebrow>KNOWLEDGE · SAG-WIKI</Eyebrow>
          <PageTitle>知识库</PageTitle>
          <PageDescription>
            {view() === "sag"
              ? "直接挂载本地文件夹，零预编译极速原文索引，每次回答均可溯源到精确行号。"
              : view() === "library"
                ? "按主题收纳原始文件、录音转写与可启停的 Skill 技能。"
                : "面试练习中沉淀下来的待复习与待补清单。"}
          </PageDescription>
        </View>
        <If when={view() === "library" && hasCollections()}>
          <Button variant="primary" size="sm" icon="plus" onPress={() => createRequest.update((value) => value + 1)}>
            {kind() === "skill" ? "上传 Skill" : "新建资料集"}
          </Button>
        </If>
      </View>

      <View class="mb-4 shrink-0 flex-row flex-wrap items-center justify-between gap-2.5">
        <Segments
          label="知识库视图"
          value={view()}
          options={[
            { value: "sag", label: "SAG 知识库" },
            { value: "library", label: "资料与技能" },
            { value: "review", label: "待复习" },
          ]}
          onChange={view.set}
        />
        <If when={view() === "library"}>
          <Segments
            label="资料类型"
            value={kind()}
            options={[
              { value: "document", label: "资料文档", icon: "layers" },
              { value: "skill", label: "Skill 技能", icon: "sparkles" },
            ]}
            onChange={kind.set}
          />
        </If>
      </View>

      <If when={view() === "sag"}>
        <SagWorkspace />
      </If>
      <If when={view() === "review"}>
        <PracticeReviewBoard />
      </If>
      <If when={view() === "library"}>
        <Library
          kind={kind()}
          createRequest={createRequest()}
          revision={revision()}
          onCollections={hasCollections.set}
          onAudio={audio.set}
        />
      </If>

      <If when={audio()}>
        {(asset) => (
          <Each of={[asset().id]}>
            {() => (
              <AudioWorkbench
                asset={asset()}
                onClose={() => audio.set(null)}
                onChanged={bump}
                onDraft={() => {
                  audio.set(null);
                  bump();
                }}
              />
            )}
          </Each>
        )}
      </If>
    </View>
  );
}
