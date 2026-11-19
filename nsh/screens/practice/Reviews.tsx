import { signal, Text, View } from "nsh";
import * as api from "../../lib/api";
import type { PracticeReview } from "../../types/practice";
import { Button } from "../../ui/Button";
import { Textarea } from "../../ui/Field";
import { toast } from "../../ui/Toast";

export const FINDING_KIND = { knowledge: "补知识", expression: "练表达", fact: "补事实" };

/** 一条待复习项：回答依据、准备动作与自己的复习笔记。 */
export function PracticeReviewRow(props: { item: PracticeReview; onSaved: () => Promise<void>; onPractice: () => void }) {
  const note = signal(props.item.note);
  const saving = signal(false);
  const save = async (status: "open" | "mastered") => {
    if (saving()) return;
    saving.set(true);
    try {
      await api.practiceReviewUpdate(props.item.sessionId, props.item.index, status, note());
      await props.onSaved();
      toast.success("复习记录已保存");
    } catch (error) {
      toast.error(String((error as Error)?.message || error));
    } finally {
      saving.set(false);
    }
  };
  const item = () => props.item;
  return (
    <View class="gap-2 rounded-lg border border-app-border p-3">
      <View class="flex-row flex-wrap gap-2">
        <Text class="shrink text-xs leading-6 font-bold text-app-text">{`${FINDING_KIND[item().finding.kind]} · ${item().finding.detail}`}</Text>
        <Text class="text-xs leading-6 text-app-text-muted">{item().status === "mastered" ? "已掌握" : "待复习"}</Text>
      </View>
      <Text class="text-xs leading-6 text-app-text">{`来源：${item().target?.label || "综合面试"} · 版本 ${item().resumeVersionId}`}</Text>
      <Text class="border-l-2 border-app-border pl-2 text-xs leading-6 text-app-text-muted">{`回答依据：${item().finding.quote}`}</Text>
      <Text class="text-xs leading-6 text-app-text">{`准备动作：${item().finding.nextAction}`}</Text>
      <Text class="text-xs text-app-text">我的复习笔记</Text>
      <Textarea label="我的复习笔记" value={note()} disabled={saving()} onChange={note.set} />
      <View class="flex-row flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={saving()} onPress={() => void save(item().status)}>
          保存笔记
        </Button>
        <Button size="sm" variant="outline" disabled={saving()} onPress={() => void save(item().status === "mastered" ? "open" : "mastered")}>
          {item().status === "mastered" ? "重新复习" : "标记已掌握"}
        </Button>
        <Button size="sm" variant="ghost" disabled={saving()} onPress={props.onPractice}>
          围绕这条再练
        </Button>
      </View>
    </View>
  );
}
