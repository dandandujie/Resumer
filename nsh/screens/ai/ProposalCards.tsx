import { signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import * as api from "../../lib/api";
import { diffSectionFields } from "../../lib/section-diff";
import { useEditorStore } from "../../stores/editor-store";
import { logError } from "../../stores/error-log-store";
import { type Proposal, useProposalsStore } from "../../stores/proposals-store";
import { useResumeStore } from "../../stores/resume-store";
import type { ResumeSection } from "../../types/resume";
import { Icon, type IconName } from "../../ui/Icon";
import { toast } from "../../ui/Toast";

const ta = (key: string, values?: Record<string, unknown>) => t(`ai.${key}`, values);

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canonical(v)]));
  return value;
}
const fingerprint = (section?: ResumeSection) => (section ? JSON.stringify([section.type, section.title, section.visible, canonical(section.content)]) : "");

const TOOL_META: Record<string, { icon: IconName; key: string }> = {
  updateSection: { icon: "wandSparkles", key: "proposalSummaryModified" },
  rewriteText: { icon: "refreshCw", key: "proposalSummaryRewrite" },
  suggestSkills: { icon: "wandSparkles", key: "proposalSummaryModified" },
  addSection: { icon: "plus", key: "proposalSummaryAdded" },
  removeSection: { icon: "trash2", key: "proposalSummaryRemoved" },
};

/** 这份提案改了哪些模块、共几处。 */
export function summarizeProposal(proposal: Proposal) {
  const before = new Map(proposal.beforeSections.map((s) => [s.id, s]));
  const after = new Set(proposal.afterSections.map((s) => s.id));
  const titles: string[] = [];
  let total = 0;
  for (const section of proposal.afterSections) {
    const previous = before.get(section.id);
    const changes = previous ? diffSectionFields(previous, section).length : 1;
    if (changes === 0) continue;
    titles.push(section.title);
    total += changes;
  }
  for (const section of proposal.beforeSections) {
    if (after.has(section.id)) continue;
    titles.push(section.title);
    total += 1;
  }
  return { titles, total };
}

/** 采纳：只在提案涉及的模块此后没被改过时写入工作稿，避免覆盖用户的编辑。 */
export function acceptProposal(proposal: Proposal) {
  const store = useResumeStore.getState();
  if (store.currentResume?.id !== proposal.resumeId) return;
  const before = new Map(proposal.beforeSections.map((s) => [s.id, s]));
  const after = new Map(proposal.afterSections.map((s) => [s.id, s]));
  const changed = new Set([...before.keys(), ...after.keys()].filter((id) => fingerprint(before.get(id)) !== fingerprint(after.get(id))));
  if ([...changed].some((id) => fingerprint(store.sections.find((s) => s.id === id)) !== fingerprint(before.get(id)))) return toast.error(ta("proposalDraftConflict"));
  const sections = store.sections.map((s) => (changed.has(s.id) ? after.get(s.id) : s)).filter((s): s is ResumeSection => !!s);
  for (const section of proposal.afterSections) if (changed.has(section.id) && !before.has(section.id)) sections.push(section);
  useEditorStore.getState().pushSnapshot(store.sections);
  store.reorderSections(sections);
  useProposalsStore.getState().acceptProposal(proposal.id);
  toast.success(ta("proposalAppliedDraft"));
}

/** 撤销：连同此后生成的提案一起丢弃（它们都建立在这份之上）。 */
export function rejectProposal(proposal: Proposal) {
  const { proposals, rejectProposal: reject } = useProposalsStore.getState();
  for (const item of proposals.filter((p) => p.createdAt >= proposal.createdAt)) reject(item.id);
  toast.success(ta("proposalRejected"));
}

function CardAction(props: { icon: IconName; primary?: boolean; disabled?: boolean; children: string; onPress: () => void }) {
  return (
    <BaseButton
      disabled={props.disabled}
      onPress={props.onPress}
      class={`flex-row items-center gap-1 rounded-md px-2 py-1 transition-colors disabled:opacity-50 focus:outline-2 focus:outline-app-accent ${props.primary ? "bg-app-text hover:bg-app-text-secondary" : "border border-app-border bg-app-surface hover:bg-app-hover"}`}
    >
      <Icon name={props.icon} size={12} color={props.primary ? "app-bg" : "app-text-secondary"} />
      <Text class={`text-[11px] font-medium ${props.primary ? "text-app-bg" : "text-app-text-secondary"}`}>{props.children}</Text>
    </BaseButton>
  );
}

/** 改稿提案卡：一句话说明改了什么，采纳后才进入工作稿。 */
export function AIProposalCard(props: { toolCallId: string }) {
  const proposal = () => useProposalsStore().proposals.find((p) => p.toolCallId === props.toolCallId);
  return (
    <If when={proposal()}>
      {(current) => {
        const summary = () => summarizeProposal(current());
        const meta = () => TOOL_META[current().toolName] ?? TOOL_META.updateSection;
        const section = () => summary().titles.slice(0, 2).join("、") + (summary().titles.length > 2 ? "…" : "");
        return (
          <View testID="ai-proposal" class="my-2 flex-row items-center gap-2 rounded-xl border border-app-border bg-app-surface-muted px-3 py-2">
            <View class="size-6 shrink-0 items-center justify-center rounded-full bg-app-text">
              <Icon name={meta().icon} size={12} color="app-bg" />
            </View>
            <View class="min-w-0 flex-1">
              <Text class="truncate text-xs font-semibold text-app-text">{ta(meta().key, { section: section() })}</Text>
              {summary().total > 0 ? <Text class="text-[11px] text-app-text-muted">{ta("proposalChangeCount", { count: summary().total })}</Text> : null}
            </View>
            <View class="shrink-0 flex-row items-center gap-1">
              <CardAction icon="undo2" onPress={() => rejectProposal(current())}>
                {ta("proposalReject")}
              </CardAction>
              <CardAction primary icon="check" onPress={() => acceptProposal(current())}>
                {ta("proposalAccept")}
              </CardAction>
            </View>
          </View>
        );
      }}
    </If>
  );
}

/** 知识库提案卡：采纳即写入知识库，撤销即丢弃。 */
export function KnowledgeProposalCard(props: { path: string; content: string; reason: string; onResolved?: (status: "accepted" | "rejected") => void }) {
  const status = signal<"pending" | "accepted" | "rejected">("pending");
  const saving = signal(false);
  const expanded = signal(false);
  const accept = async () => {
    saving.set(true);
    try {
      await api.knowledgeWrite(props.path, props.content);
      status.set("accepted");
      toast.success(ta("knowledgeProposalAccepted"));
      props.onResolved?.("accepted");
    } catch (error) {
      logError(ta("knowledgeProposalFailed"), String((error as Error)?.message || error));
    } finally {
      saving.set(false);
    }
  };
  return (
    <View class="my-2 rounded-xl border border-app-border bg-app-surface-muted px-3 py-2">
      <Text class="text-xs font-semibold text-app-text">{ta("knowledgeProposal")}</Text>
      <Text class="mt-1 truncate text-[11px] text-app-text-muted">{props.path}</Text>
      <Text class="mt-1 text-[11px] text-app-text-secondary">{ta("knowledgeProposalReason", { reason: props.reason })}</Text>
      <BaseButton onPress={() => expanded.update((open) => !open)} class="mt-2 items-start focus:outline-2 focus:outline-app-accent">
        <Text class={`text-[11px] text-app-text-muted ${expanded() ? "" : "line-clamp-3"}`}>
          {props.content}
        </Text>
      </BaseButton>
      <View class="mt-2 flex-row justify-end gap-1">
        <If when={status() === "accepted"}>
          <Text class="text-[11px] text-app-accent">{ta("knowledgeProposalAccepted")}</Text>
        </If>
        <If when={status() === "rejected"}>
          <Text class="text-[11px] text-app-text-muted">{ta("proposalRejected")}</Text>
        </If>
        <If when={status() === "pending"}>
          <CardAction
            icon="undo2"
            disabled={saving()}
            onPress={() => {
              status.set("rejected");
              props.onResolved?.("rejected");
            }}
          >
            {ta("proposalReject")}
          </CardAction>
          <CardAction primary icon="check" disabled={saving()} onPress={() => void accept()}>
            {saving() ? ta("knowledgeProposalSaving") : ta("proposalAccept")}
          </CardAction>
        </If>
      </View>
    </View>
  );
}
