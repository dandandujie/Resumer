import { signal, Text, View } from "nsh";
import { listResumes } from "../../lib/api";
import { zh } from "../../lib/locale";
import { localStorage } from "../../lib/local-storage";
import { deriveResumeWorkspace, getResumeWorkspace, listResumeWorkspaces, type ResumeWorkspaceMetadata } from "../../lib/resume-workspace-api";
import { clearResumeWorkspaceDraft, emptyResumeWorkspaceDraft, loadResumeWorkspaceDraft, type ResumeWorkspaceDraft, saveResumeWorkspaceDraft } from "../../lib/resume-workspace-draft";
import { defaultResumeWorkspaceTitle } from "../../lib/resume-workspace-title";
import { navigate } from "../../lib/router";
import type { Resume } from "../../types/resume";
import { Button } from "../../ui/Button";
import { Disclosure } from "../../ui/Controls";
import { Input, Textarea } from "../../ui/Field";
import { Icon } from "../../ui/Icon";
import { Panel, Skeleton } from "../../ui/Overlay";
import { toast } from "../../ui/Toast";

type DraftField = "goal" | "title" | "company" | "role" | "jobDescription";
const LIMITS: Record<DraftField, number> = { goal: 4000, title: 200, company: 200, role: 200, jobDescription: 40000 };
const l = (chinese: string, english: string) => (zh() ? chinese : english);

function PanelTitle(props: { title: string; description?: string }) {
  return (
    <View class="min-w-0 flex-1">
      <Text class="text-sm font-semibold tracking-[-0.15px] text-app-text">{props.title}</Text>
      {props.description ? <Text class="mt-[3px] text-xs leading-[1.6] text-app-text-muted">{props.description}</Text> : null}
    </View>
  );
}

/** 定向改稿空间：一份基础简历与由它派生的各个定向稿。每个基础简历新建一个实例。 */
export function ResumeWorkspace(props: { id: string }) {
  const id = props.id;
  const resumes = signal<Resume[]>([]);
  const metadata = signal<ResumeWorkspaceMetadata[]>([]);
  const current = signal<ResumeWorkspaceMetadata | null>(null);
  const loading = signal(true);
  const loadError = signal("");
  const creating = signal(false);
  const error = signal("");
  const optionalOpen = signal(false);
  const draftError = signal("");
  let initial = emptyResumeWorkspaceDraft();
  try {
    initial = loadResumeWorkspaceDraft(localStorage, id);
  } catch (cause) {
    draftError.set(String(cause));
  }
  const draft = signal<ResumeWorkspaceDraft>(initial);
  // 失败或结果不明的请求必须以同一标识重试，不能再造一份副本。
  let request = initial.request;

  const persistDraft = (next: ResumeWorkspaceDraft) => {
    try {
      saveResumeWorkspaceDraft(localStorage, id, next);
      draftError.set("");
      return true;
    } catch (cause) {
      draftError.set(String(cause));
      return false;
    }
  };
  const change = (field: DraftField, value: string) => {
    const next = { ...draft(), [field]: [...value].slice(0, LIMITS[field]).join(""), request };
    draft.set(next);
    persistDraft(next);
  };
  const load = () => {
    loading.set(true);
    loadError.set("");
    Promise.all([listResumes(), listResumeWorkspaces(), getResumeWorkspace(id)])
      .then(([items, contexts, detail]) => {
        resumes.set(items as Resume[]);
        metadata.set(contexts);
        current.set(detail);
      })
      .catch((cause) => loadError.set(String(cause)))
      .finally(() => loading.set(false));
  };
  load();

  const baseId = () => current()?.baseResumeId || id;
  const base = () => resumes().find((item) => item.id === baseId());
  const targets = () => metadata().filter((item) => item.sourceResumeId && item.baseResumeId === baseId());
  const create = async () => {
    const source = base();
    const { goal, title, company, role, jobDescription } = draft();
    if (!goal.trim() || creating() || !source) return;
    const values = { sourceResumeId: source.id, title: title.trim() || defaultResumeWorkspaceTitle(source.title, goal), goal: goal.trim(), company: company.trim(), role: role.trim(), jobDescription: jobDescription.trim() };
    const fingerprint = JSON.stringify(values);
    if (request?.fingerprint !== fingerprint) request = { id: crypto.randomUUID(), fingerprint };
    // 先把操作标识落盘再发起：结果不明时重开页面仍是同一次操作。
    if (!persistDraft({ ...draft(), request })) return;
    creating.set(true);
    error.set("");
    try {
      const targetId = await deriveResumeWorkspace({ ...values, requestId: request.id });
      try {
        clearResumeWorkspaceDraft(localStorage, id);
      } catch (cause) {
        toast.error(l(`版本已保存，但本机草稿未能清理：${String(cause)}`, `Version saved, but the local draft could not be cleared: ${String(cause)}`));
      }
      navigate({ name: "editor", id: targetId });
    } catch (cause) {
      error.set(String(cause));
    } finally {
      creating.set(false);
    }
  };
  const sourceNote = (target: ResumeWorkspaceMetadata) =>
    target.sourceMissing ? l(" · 来源已删除，快照保留", " · Source deleted; snapshot retained") : target.sourceChanged ? l(" · 来源已更新，此稿保留创建时内容", " · Source updated; this version retains its original content") : "";
  const field = (name: DraftField, label: string, placeholder?: string) => (
    <View class="min-w-0 flex-1 gap-1">
      <Text class="text-xs text-app-text">{label}</Text>
      <Input label={label} disabled={creating()} value={draft()[name]} placeholder={placeholder} onChange={(value) => change(name, value)} />
    </View>
  );

  return (
    <View testID="resume-workspace" class="mx-auto w-full max-w-[1120px] gap-6 px-8 pt-[30px] pb-9">
      <Button variant="ghost" size="sm" icon="arrowLeft" class="self-start" onPress={() => navigate({ name: "dashboard" })}>
        {l("我的简历", "My resumes")}
      </Button>
      <View>
        <Text class="mb-[5px] text-[10px] font-semibold tracking-[1.2px] text-app-text-muted">RESUME WORKSPACE</Text>
        <Text class="text-[26px] leading-[1.3] font-[650] tracking-[-0.7px] text-app-text">{l("定向改稿", "Tailor your resume")}</Text>
        <Text class="mt-2 text-[13px] leading-[1.6] text-app-text-muted">{l("从同一份基础经历出发，为不同岗位或场景准备版本。", "Prepare versions for different roles and situations from one base.")}</Text>
      </View>
      <If when={loading()}>
        <Skeleton class="h-40 rounded-lg" />
      </If>
      <If when={!loading() && loadError()}>
        <Panel class="items-start gap-3">
          <Text role="alert" class="text-sm text-app-text">
            {loadError()}
          </Text>
          <Button variant="outline" size="sm" onPress={load}>
            {l("重新加载", "Retry")}
          </Button>
        </Panel>
      </If>
      <If when={!loading() && !loadError()}>
        <Panel>
          <View class="mb-3 flex-row items-center justify-between gap-3">
            <PanelTitle
              title={base()?.title || current()?.baseTitle || ""}
              description={base() ? l("基础简历 · 持续积累完整经历", "Base resume · your full experience") : l("基础简历已删除，已有定向稿与来源快照仍保留。", "Base deleted. Existing versions and their source snapshots are retained.")}
            />
            <If when={base()}>
              <Button variant="outline" size="sm" trailingIcon="arrowUpRight" onPress={() => navigate({ name: "editor", id: base()!.id })}>
                {l("编辑基础简历", "Edit base")}
              </Button>
            </If>
          </View>
        </Panel>
        <If when={base()}>
          <Panel class="gap-4">
            <PanelTitle title={l("准备一个版本", "Prepare a version")} description={l("先保存独立副本，再手动编辑或邀请 AI 一起改。", "Save an independent copy, then edit it or ask AI for suggestions.")} />
            <View class="gap-2">
              <Text class="text-xs font-medium text-app-text">{l("这次想怎么改？", "What would you like to change?")}</Text>
              <Textarea
                testID="workspace-goal"
                disabled={creating()}
                value={draft().goal}
                placeholder={l("例如：投递数据分析实习，突出课程项目；或准备一份英文交流版", "For example: highlight projects for an internship, or prepare an English version")}
                onChange={(value) => change("goal", value)}
              />
            </View>
            <Disclosure title={l("名称、岗位与参考资料（选填）", "Name, role and reference material (optional)")} open={optionalOpen()} onToggle={() => optionalOpen.update((value) => !value)}>
              {field("title", l("版本名称", "Version name"), l("根据需求自动命名", "Named from your goal"))}
              <View class="flex-row gap-3">
                {field("company", l("公司", "Company"))}
                {field("role", l("岗位", "Role"))}
              </View>
              <View class="gap-1">
                <Text class="text-xs text-app-text">{l("职位描述 / 参考资料", "Job description / reference")}</Text>
                <Textarea disabled={creating()} value={draft().jobDescription} onChange={(value) => change("jobDescription", value)} />
              </View>
            </Disclosure>
            <If when={draftError()}>
              <View role="alert" class="flex-row flex-wrap items-center gap-2">
                <Text class="shrink text-xs text-destructive">
                  {l(`本机草稿未能暂存或恢复，请保留此页重试：${draftError()}`, `Local draft could not be saved or restored. Keep this page open and retry: ${draftError()}`)}
                </Text>
                <Button variant="ghost" size="sm" onPress={() => persistDraft({ ...draft(), request })}>
                  {l("重试暂存", "Retry saving draft")}
                </Button>
              </View>
            </If>
            <If when={error()}>
              <Text role="alert" class="text-sm text-destructive">
                {error()}
              </Text>
            </If>
            <Button testID="workspace-create" variant="primary" size="sm" icon="plus" class="self-start" disabled={creating() || !draft().goal.trim()} onPress={() => void create()}>
              {creating() ? l("正在准备…", "Preparing…") : error() ? l("重试准备版本", "Retry") : l("准备版本并编辑", "Prepare and edit")}
            </Button>
          </Panel>
        </If>
        <View class="gap-3">
          <Text class="text-sm font-semibold tracking-[-0.15px] text-app-text">{l(`已有定向稿 · ${targets().length}`, `Your versions · ${targets().length}`)}</Text>
          <If
            when={targets().length > 0}
            else={
              <Panel class="min-h-[120px] items-center justify-center gap-2.5">
                <Icon name="fileText" size={24} color="app-text-muted" />
                <Text class="text-[13px] text-app-text-muted">{l("还没有定向稿。写一句需求，就能开始。", "No versions yet. Start with a short goal.")}</Text>
              </Panel>
            }
          >
            <Each of={targets()} key={(target) => target.resumeId}>
              {(target) => (
                <Panel>
                  <View class="mb-3 flex-row items-center justify-between gap-3">
                    <View class="min-w-0 flex-1">
                      <Text class="text-sm font-semibold tracking-[-0.15px] text-app-text">{resumes().find((item) => item.id === target().resumeId)?.title || l("定向稿", "Version")}</Text>
                      <Text class="mt-1 text-xs text-app-text-muted">{target().context?.goal ?? ""}</Text>
                      <Text class="mt-2 text-[11px] text-app-text-muted">{[target().context?.company, target().context?.role].filter(Boolean).join(" · ")}</Text>
                    </View>
                    <Button variant="outline" size="sm" trailingIcon="arrowUpRight" onPress={() => navigate({ name: "editor", id: target().resumeId })}>
                      {l("继续改稿", "Edit version")}
                    </Button>
                  </View>
                  <Text class="text-[11px] text-app-text-muted">{`${l("创建时来源：", "Source at creation: ")}${target().sourceTitle ?? ""}${sourceNote(target())}`}</Text>
                </Panel>
              )}
            </Each>
          </If>
        </View>
      </If>
    </View>
  );
}
