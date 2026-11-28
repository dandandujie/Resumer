import { cleanup, effect, Image, keymap, mount, Scroll, setColorScheme, signal, Text, View } from "nsh";
import { Button as BaseButton, Scrollbar } from "nsh/base";
import { Application, Menu, titleBar, Tray, Window, type WindowRef } from "nsh/desktop";
import { t } from "nsh/i18n";
import Sora from "./assets/fonts/sora-latin-wght-normal.woff2";
import logo from "./assets/logo-icon.svg";
// 第三方许可与版权声明随应用分发（界面不显示它们，导入只为打包时带上）。
import "./lib/license-assets";
import { zh } from "./lib/locale";
import { listen } from "./lib/native";
import { getNoteReminder } from "./lib/note-reminder-api";
import { navigate, type Route, route } from "./lib/router";
import { CreateResumeDialog } from "./screens/dashboard/CreateResumeDialog";
import { Settings } from "./screens/settings/Settings";
import { showDesktopNote, startReminderClock } from "./screens/notes/desktop-note";
import { Insights } from "./screens/insights/Insights";
import { Knowledge } from "./screens/knowledge/Knowledge";
import { DesktopNote } from "./screens/notes/DesktopNote";
import { WorkNotes } from "./screens/notes/WorkNotes";
import { ResumeWorkspace } from "./screens/workspace/ResumeWorkspace";
import { Dashboard, refreshResumes } from "./screens/dashboard/Dashboard";
import { GenerateResumeDialog } from "./screens/dashboard/GenerateResumeDialog";
import { ImportDialog } from "./screens/editor/dialogs/ImportDialog";
import { Editor } from "./screens/editor/Editor";
import { logError } from "./stores/error-log-store";
import { useUIStore } from "./stores/ui-store";
import { hasUnsaved, useUnsavedStore } from "./stores/unsaved-store";
import { Button } from "./ui/Button";
import { Icon, type IconName } from "./ui/Icon";
import { ErrorLog } from "./ui/ErrorLog";
import { FEEDBACK } from "./ui/Motion";
import { ConfirmHost } from "./ui/Overlay";
import { PageBoundary } from "./ui/PageBoundary";
import { APP_SCROLLBARS, PAGE_SCROLLBAR } from "./ui/Scrollbars";
import { Toaster } from "./ui/Toast";
import { UnsavedGuard } from "./ui/UnsavedGuard";

const APP_NAME = "Resumer";
Scrollbar.setTheme(APP_SCROLLBARS);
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
      class={`min-h-10 w-full flex-row items-center gap-[9px] rounded-[7px] px-2.5 py-[7px] hover:bg-app-hover selected:bg-app-selection focus:outline-2 focus:outline-app-accent ${FEEDBACK}`}
    >
      <Icon name={props.icon} size={15} color={props.current ? "app-accent" : "app-text-secondary"} />
      <Text class={`text-xs font-medium ${props.current ? "text-app-text" : "text-app-text-secondary"}`}>{props.label}</Text>
    </BaseButton>
  );
}

function Page() {
  const current = () => route();
  return (
    <>
      <If when={current().name === "dashboard"}>
        <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 flex-1">
          <Dashboard />
        </Scroll>
      </If>
      <If when={current().name === "workNotes"}>
        <WorkNotes />
      </If>
      <If when={current().name === "resumeWorkspace" ? (current() as { id: string }).id : null}>
        {(id) => (
          // 每份基础简历一个改稿空间实例。
          <Each of={[id()]}>
            {(workspace) => (
              <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 flex-1">
                <ResumeWorkspace id={workspace()} />
              </Scroll>
            )}
          </Each>
        )}
      </If>
      <If when={current().name === "insights"}>
        <Insights />
      </If>
      <If when={current().name === "knowledge"}>
        <Knowledge />
      </If>
    </>
  );
}

const pageTitle = (): { label: string; icon: IconName } => {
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
    <View class="flex-1 flex-row overflow-hidden bg-app-sidebar">
      <View desktop={{ windowDrag: true }} accessibilityLabel={zh() ? "主导航" : "Main navigation"} class="w-(--sidebar-width) shrink-0 border-r border-app-border px-4 pt-10 pb-4">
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
            <Icon name={pageTitle().icon} size={14} color="app-text-secondary" />
            <Text class="text-[13px] font-medium text-app-text-secondary">{pageTitle().label}</Text>
          </View>
          <View class="flex-row items-center gap-1.5">
            <Text class="text-[10px] text-app-text-muted">{t("dashboard.localBadge")}</Text>
            <Button size="icon-xs" variant="ghost" icon="settings" label={t("settings.title")} onPress={() => openModal("settings")} />
          </View>
        </View>
        <PageBoundary>
          <Page />
        </PageBoundary>
      </View>
      <CreateResumeDialog open={modal() === "create-resume"} onClose={closeModal} onImport={() => openModal("import")} />
      <GenerateResumeDialog open={modal() === "generate-resume"} onClose={closeModal} onCreated={() => void refreshResumes()} />
      <ImportDialog open={modal() === "import"} onClose={closeModal} onImported={() => void refreshResumes()} />
    </View>
  );
}

const RESTART_EVENT = "app-restart";

function MainContent() {
  const editorId = () => {
    const current = route();
    return current.name === "editor" ? current.id : null;
  };
  keymap.bind({
    "mod+shift+j": () => {
      const { activeModal } = useUIStore.getState();
      if (!activeModal || activeModal === "work-note") showDesktopNote(true);
    },
  });
  return (
    // 全应用的文字基准：13px、1.5 倍行高，英文界面用 Sora、中文界面用系统字体；浮层与小窗一并继承。
    <View class={`flex-1 bg-app-bg text-[13px] leading-[1.5] text-app-text ${zh() ? "" : `font-[${Sora}]`}`}>
      <If when={editorId()} else={<Shell />}>
        {(id) => (
          // 每份简历一个编辑器实例：换简历时整块重建。
          <Each of={[id()]}>
            {(current) => (
              <PageBoundary>
                <Editor id={current()} />
              </PageBoundary>
            )}
          </Each>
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

function App() {
  // 应用外观跟随设置；简历纸张不受影响。
  effect(() => setColorScheme(useUIStore().theme));
  let main: WindowRef | undefined;
  const showMain = () => (main ?? Window.get("main"))?.focus();
  const reminderEnabled = signal(false);
  const loadReminder = () => getNoteReminder().then((state) => reminderEnabled.set(state.config.enabled), (error) => logError("桌面提醒", String((error as Error)?.message || error)));
  void loadReminder();
  void listen("note-reminder-changed", () => void loadReminder());
  void listen(RESTART_EVENT, () => Application.restart());
  /** 有未保存的修改时先唤起主窗并询问，再执行会丢弃界面状态的动作。 */
  const guarded = (action: () => void) => {
    if (!hasUnsaved()) return action();
    showMain();
    useUnsavedStore.getState().ask(action);
  };
  // 用自定义退出项替代系统默认 role: "quit"，保证 ⌘Q 与菜单栏退出同样经过未保存确认。
  effect(() => {
    const chinese = zh();
    Menu.setApplicationMenu([
      {
        label: APP_NAME,
        submenu: [
          { role: "about" },
          { type: "separator" },
          {
            label: chinese ? "设置…" : "Settings…",
            shortcut: "mod+,",
            onSelect: () => {
              showMain();
              useUIStore.getState().openModal("settings");
            },
          },
          { type: "separator" },
          { role: "hide" },
          { role: "hideOthers" },
          { role: "showAll" },
          { type: "separator" },
          {
            label: chinese ? `退出 ${APP_NAME}` : `Quit ${APP_NAME}`,
            shortcut: "mod+q",
            onSelect: () => guarded(() => Application.quit()),
          },
        ],
      },
      {
        label: chinese ? "编辑" : "Edit",
        submenu: [
          { role: "undo" },
          { role: "redo" },
          { type: "separator" },
          { role: "cut" },
          { role: "copy" },
          { role: "paste" },
          { role: "selectAll" },
        ],
      },
      {
        label: chinese ? "窗口" : "Window",
        submenu: [
          { role: "minimize" },
          { role: "zoom" },
          { role: "toggleFullScreen" },
          { type: "separator" },
          { role: "close" },
        ],
      },
    ]);
  });
  // 接入 nsh v0.7 桌面生命周期：拦截 Dock/菜单/快捷键退出请求，并在点 Dock 图标时重新唤起主窗。
  const offQuitRequest = Application.on("quitRequest", () => guarded(() => Application.quit()));
  const offReopen = Application.on("reopen", showMain);
  cleanup(() => {
    offQuitRequest();
    offReopen();
  });
  effect(() => {
    const chinese = zh();
    Tray.set(
      reminderEnabled()
        ? {
            tooltip: chinese ? "Resumer · 随手记" : "Resumer · Quick Note",
            menu: [
              { label: chinese ? "打开 Resumer" : "Open Resumer", onSelect: showMain },
              { label: chinese ? "随手记一段" : "Quick Note", onSelect: () => showDesktopNote(true) },
              { label: chinese ? "退出 Resumer" : "Quit Resumer", onSelect: () => guarded(() => Application.quit()) },
            ],
          }
        : null,
    );
  });
  const clock = startReminderClock(() => !!(main ?? Window.get("main"))?.state()?.visible && !!(main ?? Window.get("main"))?.state()?.focused);
  cleanup(() => clearInterval(clock));
  return (
    <>
      {/* nsh v0.7 窗口模型 v2：多窗口桌面应用在根部显式声明各顶层 <Window> 场景。 */}
      <Window
        id="main"
        ref={(node: WindowRef) => (main = node)}
        title={APP_NAME}
        defaultSize={{ width: 1440, height: 960 }}
        minSize={{ width: 1200, height: 760 }}
        defaultPosition="center"
        titleBar={{ style: "hidden", height: 28 }}
        closeOnPress={false}
        onClosePress={() => (reminderEnabled() ? (main ?? Window.get("main"))?.hide() : guarded(() => Application.quit()))}
      >
        <MainContent />
      </Window>
      <DesktopNote onShowMain={showMain} />
    </>
  );
}


mount(App);
