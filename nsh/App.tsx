import { effect, Image, mount, Scroll, setColorScheme, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { titleBar } from "nsh/desktop";
import { t } from "nsh/i18n";
import logo from "./assets/logo-icon.svg";
import { zh } from "./lib/locale";
import { navigate, type Route, route } from "./lib/router";
import { CreateResumeDialog } from "./screens/dashboard/CreateResumeDialog";
import { Settings } from "./screens/settings/Settings";
import { Dashboard, refreshResumes } from "./screens/dashboard/Dashboard";
import { GenerateResumeDialog } from "./screens/dashboard/GenerateResumeDialog";
import { ImportDialog } from "./screens/editor/dialogs/ImportDialog";
import { Editor } from "./screens/editor/Editor";
import { useUIStore } from "./stores/ui-store";
import { Button } from "./ui/Button";
import { Icon, type IconName } from "./ui/Icon";
import { ErrorLog } from "./ui/ErrorLog";
import { ConfirmHost } from "./ui/Overlay";
import { Toaster } from "./ui/Toast";
import { UnsavedGuard } from "./ui/UnsavedGuard";

const APP_NAME = "Resumer";
const NAVIGATION: { route: Route["name"]; label: string; icon: IconName }[] = [
  { route: "dashboard", label: "dashboard.title", icon: "fileText" },
  { route: "insights", label: "dashboard.journalTitle", icon: "bookOpenCheck" },
  { route: "knowledge", label: "dashboard.knowledgeNav", icon: "library" },
];

/** 定向改稿空间归在“我的简历”下，导航高亮随之。 */
const navigationOf = (name: Route["name"]) => (name === "resumeWorkspace" ? "dashboard" : name);

function NavItem(props: { label: string; icon: IconName; current: boolean; onPress: () => void }) {
  return (
    <BaseButton
      selected={props.current}
      onPress={props.onPress}
      class="min-h-10 w-full flex-row items-center gap-[9px] rounded-[7px] px-2.5 py-[7px] transition-colors duration-[120ms] hover:bg-app-hover selected:bg-app-selection focus:outline-2 focus:outline-app-accent"
    >
      <Icon name={props.icon} size={15} color={props.current ? "app-accent" : "app-text-secondary"} />
      <Text class={`text-xs font-medium ${props.current ? "text-app-text" : "text-app-text-secondary"}`}>{props.label}</Text>
    </BaseButton>
  );
}

/** 尚未移植到 nsh 的页面：明确告知，而不是留白或假装可用。 */
function Pending(props: { name: string }) {
  return (
    <View class="flex-1 items-center justify-center gap-2 p-8">
      <Icon name="circleAlert" size={24} color="app-text-muted" />
      <Text class="text-[13px] text-app-text-muted">{`“${props.name}”尚未移植到 nsh 版本。`}</Text>
    </View>
  );
}

function Page() {
  const name = () => route().name;
  return (
    <If when={name() === "dashboard"} else={<Pending name={current().label} />}>
      <Scroll class="min-h-0 flex-1">
        <Dashboard />
      </Scroll>
    </If>
  );
}

const current = (): { label: string; icon: IconName } => {
  const name = route().name;
  if (name === "resumeWorkspace") return { label: zh() ? "定向改稿" : "Tailoring workspace", icon: "fileText" };
  if (name === "workNotes") return { label: zh() ? "我的经历" : "My experience", icon: "notebookPen" };
  if (name === "editor") return { label: zh() ? "编辑简历" : "Edit resume", icon: "fileText" };
  const item = NAVIGATION.find((entry) => entry.route === name)!;
  return { label: t(item.label), icon: item.icon };
};

/** 工作台外壳：左侧主导航加当前页面。 */
function Shell() {
  const modal = () => useUIStore().activeModal;
  const { openModal, closeModal } = useUIStore.getState();
  return (
    <View class="flex-1 flex-row overflow-hidden bg-app-sidebar text-[13px] text-app-text">
      <View desktop={{ windowDrag: true }} accessibilityLabel={zh() ? "主导航" : "Main navigation"} class="w-[208px] shrink-0 border-r border-app-border px-4 pt-10 pb-4">
        <BaseButton onPress={() => navigate({ name: "dashboard" })} class="flex-row items-center gap-[9px] px-2.5 pt-[9px] pb-[22px]">
          <Image src={logo} style={{ width: 23, height: 23, borderRadius: 6 }} />
          <Text class="text-sm font-[650] tracking-[-0.4px] text-app-text">{APP_NAME}</Text>
        </BaseButton>
        <Text class="mx-2.5 mt-[13px] mb-[7px] text-[10px] font-semibold tracking-[1.1px] text-app-text-muted">WORKSPACE</Text>
        <View class="gap-1">
          <Each of={NAVIGATION} key={(item) => item.route}>
            {(item) => (
              <NavItem
                label={t(item().label)}
                icon={item().icon}
                current={navigationOf(route().name) === item().route}
                onPress={() => navigate({ name: item().route } as Route)}
              />
            )}
          </Each>
        </View>
        <View class="mt-auto pt-4">
          <NavItem label={t("settings.title")} icon="settings" current={false} onPress={() => openModal("settings")} />
          <View class="m-2.5 flex-row items-center gap-1.5">
            <Icon name="lockKeyhole" size={12} color="app-text-muted" />
            <Text class="text-[10px] text-app-text-muted">{zh() ? "本机保存 · 无需登录" : "On this Mac · No account"}</Text>
          </View>
        </View>
      </View>
      <View class="min-w-0 flex-1 overflow-hidden bg-app-bg">
        <View
          desktop={{ windowDrag: true }}
          class="h-[60px] min-h-[60px] flex-row items-center justify-between gap-3 border-b border-app-border bg-app-sidebar pl-7"
          style={{ paddingRight: titleBar().right + 28 }}
        >
          <View class="flex-row items-center gap-2">
            <Icon name={current().icon} size={14} color="app-text-secondary" />
            <Text class="text-[13px] font-medium text-app-text-secondary">{current().label}</Text>
          </View>
          <View class="flex-row items-center gap-1.5">
            <Text class="text-[10px] text-app-text-muted">{t("dashboard.localBadge")}</Text>
            <Button size="icon-xs" variant="ghost" icon="settings" label={t("settings.title")} onPress={() => openModal("settings")} />
          </View>
        </View>
        <Page />
      </View>
      <CreateResumeDialog open={modal() === "create-resume"} onClose={closeModal} onImport={() => openModal("import")} />
      <GenerateResumeDialog open={modal() === "generate-resume"} onClose={closeModal} onCreated={() => void refreshResumes()} />
      <ImportDialog open={modal() === "import"} onClose={closeModal} onImported={() => void refreshResumes()} />
    </View>
  );
}

function App() {
  // 应用外观跟随设置；简历纸张不受影响。
  effect(() => setColorScheme(useUIStore().theme));
  const editorId = () => {
    const current = route();
    return current.name === "editor" ? current.id : null;
  };
  return (
    <View class="flex-1 bg-app-bg">
      <If when={editorId()} else={<Shell />}>
        {(id) => (
          // 每份简历一个编辑器实例：换简历时整块重建。
          <Each of={[id()]}>{(current) => <Editor id={current()} />}</Each>
        )}
      </If>
      <If when={useUIStore().activeModal === "settings"}>
        <Settings />
      </If>
      <ConfirmHost />
      <UnsavedGuard />
      <ErrorLog />
      <Toaster />
    </View>
  );
}


mount(App);
