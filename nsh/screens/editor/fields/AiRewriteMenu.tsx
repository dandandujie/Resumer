import { t } from "nsh/i18n";
import { type AiRewriteContext, type AiRewriteMode, buildRewriteInstruction } from "../../../lib/ai-rewrite";
import { practiceTargets } from "../../../lib/interview-practice";
import { useEditorStore } from "../../../stores/editor-store";
import { useResumeStore } from "../../../stores/resume-store";
import { useUIStore } from "../../../stores/ui-store";
import { Button } from "../../../ui/Button";
import type { IconName } from "../../../ui/Icon";
import { Menu, type MenuAction } from "../../../ui/Overlay";

export type { AiRewriteContext };

const MODES: { mode: AiRewriteMode; icon: IconName }[] = [
  { mode: "clear", icon: "sparkles" },
  { mode: "quantify", icon: "chartColumn" },
  { mode: "star", icon: "workflow" },
  { mode: "jd", icon: "target" },
];

/** 「AI 改写这一条」：把一条精确的改写指令交给右侧助手，提案仍由用户审阅后采纳。 */
export function AiRewriteMenu(props: { text: string; context: AiRewriteContext }) {
  const run = (mode: AiRewriteMode) => {
    const resume = useResumeStore.getState().currentResume;
    const text = buildRewriteInstruction(mode, props.text.trim(), props.context, resume?.language || "zh");
    useEditorStore.getState().setPendingAiMessage({ text, resumeId: resume?.id });
    useEditorStore.getState().setRightPaneTab("ai");
  };
  const practiceTarget = () =>
    practiceTargets(useResumeStore().sections).find(
      (target) =>
        target.sectionId === props.context.sectionId &&
        (!props.context.itemId || target.itemId === props.context.itemId) &&
        (!props.context.fieldPath || target.field === props.context.fieldPath) &&
        target.text === props.text,
    );
  const items = (): MenuAction[] => [
    ...MODES.map(({ mode, icon }) => ({
      label: t(`editor.aiRewrite.${mode}.label`),
      description: t(`editor.aiRewrite.${mode}.description`),
      icon,
      onSelect: () => run(mode),
    })),
    ...(practiceTarget()
      ? [
          {
            label: t("editor.aiRewrite.practice"),
            icon: "messageSquareText" as const,
            separated: true,
            onSelect: () => {
              useEditorStore.getState().setToolPrefill({ practiceTarget: practiceTarget() });
              useUIStore.getState().openModal("interview");
            },
          },
        ]
      : []),
  ];
  return (
    <Menu
      wideIcons
      class="w-56"
      hint={t("editor.aiRewrite.hint")}
      items={items()}
      trigger={
        <Button variant="ghost" size="xs" icon="sparkles" label={t("editor.aiRewrite.menu")} disabled={!props.text.trim()} class="h-6 px-1">
          {t("editor.aiRewrite.trigger")}
        </Button>
      }
    />
  );
}
