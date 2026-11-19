import { applyJournalActions } from "../../lib/workspace-actions";
import { type Application, useJournalStore } from "../../stores/journal-store";
import { toast } from "../../ui/Toast";
import { WorkspaceAssistant } from "../ai/WorkspaceAssistant";

type Base = { applications: Application[]; view?: string };
/** 随请求发送的投递条数与各字段长度上限：控制上下文体积。 */
const MAX_APPLICATIONS = 150;
const JD_LIMIT_SINGLE = 20_000;
const JD_LIMIT_LIST = 500;
const NOTES_LIMIT = 1000;

const EXAMPLES: Record<string, string[]> = {
  interviews: ["记下二面：下周五14点视频面试，重点准备项目架构", "把刚才的面试问答整理到对应轮次"],
  outcome: ["今天收到 Offer，帮我记录结果和复盘重点"],
  overview: ["我今天通过 Boss 投了星河科技的前端工程师", "根据本周面试记录，帮我安排接下来的准备重点"],
};

/** 用自然语言管理求职记录：给出某条投递时只针对它，否则面向全部投递。 */
export function ApplicationAssistant(props: { application?: Application; view?: string; onCreated?: (id: string) => void }) {
  const application = props.application;
  const view = () => props.view ?? "overview";
  return (
    <WorkspaceAssistant
      inputKey={application ? `application:${application.id}` : "activity"}
      scope={application ? "application" : "activity"}
      title="自然语言管理求职记录"
      placeholder={application ? "例如：二面改到下周五下午两点，帮我整理面试记录和准备重点…" : "记一次投递、更新进展、安排面试，或询问接下来该怎么准备…"}
      examples={EXAMPLES[view()] ?? EXAMPLES.overview}
      context={() => {
        const all = useJournalStore.getState().applications;
        return { applications: application ? [all.find((a) => a.id === application.id) || application] : all, view: view() };
      }}
      requestContext={(base) => {
        const b = base as Base;
        return {
          ...b,
          applications: b.applications.slice(0, MAX_APPLICATIONS).map((a) => ({
            ...a,
            jd: a.jd.slice(0, application ? JD_LIMIT_SINGLE : JD_LIMIT_LIST),
            notes: a.notes.slice(0, NOTES_LIMIT),
            interviews: a.interviews.map((r) => ({ ...r, notes: r.notes?.slice(0, NOTES_LIMIT) })),
          })),
        };
      }}
      targetLabel={(action, base) => {
        const target = (base as Base).applications.find((a) => a.id === action.targetId);
        if (!target) return "新建投递记录";
        const detail = action.kind === "interview" ? (action.roundId ? "更新面试轮次" : "新增面试轮次") : action.kind === "outcome" ? "结果" : "";
        return [target.company, target.role, detail].filter(Boolean).join(" · ");
      }}
      onApply={async (actions, base) => {
        const ids = await applyJournalActions(actions, (base as Base).applications);
        toast.success("已更新求职记录");
        if (!(base as Base).applications.length && ids[0]) props.onCreated?.(ids[0]);
      }}
    />
  );
}
