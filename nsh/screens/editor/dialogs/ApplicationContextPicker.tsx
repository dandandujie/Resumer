import { Text, View } from "nsh";
import { type Application, useJournalStore } from "../../../stores/journal-store";
import { Select } from "../../../ui/Field";

const PLACEHOLDER = "选择一条投递记录（可选）";
const NONE = "__none__";

/** 用户明确选择上下文，避免把最近一次投递误当成这次的目标。 */
export function ApplicationContextPicker(props: { resumeId: string; value: string | null; onChoose: (application: Application) => void }) {
  const matching = () => useJournalStore().applications.filter((a) => a.resumeId === props.resumeId);
  return (
    <If when={matching().length > 0}>
      <View class="gap-2">
        <Text class="text-xs text-app-text-muted">从已有投递带入，不必重新填写</Text>
        <Select
          label={PLACEHOLDER}
          value={props.value || NONE}
          options={[
            { value: NONE, label: PLACEHOLDER, disabled: true },
            ...matching().map((a) => ({ value: a.id, label: [a.company, a.role].filter(Boolean).join(" · ") || "尚未命名的投递" })),
          ]}
          onChange={(id) => {
            const application = matching().find((a) => a.id === id);
            if (application) props.onChoose(application);
          }}
        />
      </View>
    </If>
  );
}
