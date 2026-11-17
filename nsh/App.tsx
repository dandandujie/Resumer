import { mount, Scroll, signal, Text, View, Image } from "nsh";
import { Button } from "nsh/base";
import { titleBar } from "nsh/desktop";
import { t } from "nsh/i18n";
import logo from "./assets/logo-icon.svg";
import { Dashboard } from "./screens/Dashboard";
import { Icon, type IconName } from "./ui/Icon";

type Route = "dashboard" | "insights" | "knowledge";

const NAVIGATION: { route: Route; label: string; icon: IconName }[] = [
  { route: "dashboard", label: "dashboard.title", icon: "fileText" },
  { route: "insights", label: "dashboard.journalTitle", icon: "bookOpenCheck" },
  { route: "knowledge", label: "dashboard.knowledgeNav", icon: "library" },
];

const route = signal<Route>("dashboard");

function NavItem(props: { label: string; icon: IconName; current: boolean; onPress: () => void }) {
  return (
    <Button
      selected={props.current}
      onPress={props.onPress}
      class="min-h-10 w-full flex-row items-center gap-[9px] rounded-[7px] px-2.5 py-[7px] transition-colors duration-[120ms] hover:bg-app-hover selected:bg-app-selection"
    >
      <Icon name={props.icon} size={15} color={props.current ? "app-accent" : "app-text-secondary"} />
      <Text class={`text-xs font-medium ${props.current ? "text-app-text" : "text-app-text-secondary"}`}>{props.label}</Text>
    </Button>
  );
}

function App() {
  const current = () => NAVIGATION.find((item) => item.route === route())!;
  return (
    <View class="flex-1 flex-row overflow-hidden bg-app-sidebar text-[13px] text-app-text">
      <View desktop={{ windowDrag: true }} class="w-[208px] shrink-0 border-r border-app-border px-4 pt-10 pb-4">
        <View class="flex-row items-center gap-[9px] px-2.5 pt-[9px] pb-[22px]">
          <Image src={logo} style={{ width: 23, height: 23, borderRadius: 6 }} />
          <Text class="text-sm font-[650] tracking-[-0.4px]">Resumer</Text>
        </View>
        <Text class="mx-2.5 mt-[13px] mb-[7px] text-[10px] font-semibold tracking-[1.1px] text-app-text-muted">WORKSPACE</Text>
        <View class="gap-1">
          <Each of={NAVIGATION} key={(item) => item.route}>
            {(item) => (
              <NavItem
                label={t(item().label)}
                icon={item().icon}
                current={route() === item().route}
                onPress={() => route.set(item().route)}
              />
            )}
          </Each>
        </View>
        <View class="mt-auto pt-4">
          <View class="m-2.5 flex-row items-center gap-1.5">
            <Icon name="lockKeyhole" size={12} color="app-text-muted" />
            <Text class="text-[10px] text-app-text-muted">本机保存 · 无需登录</Text>
          </View>
        </View>
      </View>
      <View class="min-w-0 flex-1 overflow-hidden bg-app-bg">
        <View
          desktop={{ windowDrag: true }}
          class="h-[60px] min-h-[60px] flex-row items-center justify-between gap-3 border-b border-app-border bg-app-sidebar px-7"
          style={{ paddingRight: titleBar().right + 28 }}
        >
          <View class="flex-row items-center gap-2">
            <Icon name={current().icon} size={14} color="app-text-muted" />
            <Text class="text-[11px] font-medium text-app-text-muted">{t(current().label)}</Text>
          </View>
          <Text class="text-[10px] text-app-text-muted">{t("dashboard.localBadge")}</Text>
        </View>
        <Scroll class="min-h-0 flex-1">
          <If when={route() === "dashboard"} else={<Text class="p-8 text-xs text-app-text-muted">此页面尚未迁移到 nsh。</Text>}>
            <Dashboard />
          </If>
        </Scroll>
      </View>
    </View>
  );
}

mount(App);
