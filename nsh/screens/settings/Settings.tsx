import { effect, openUrl, Scroll, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { t } from "nsh/i18n";
import { classifyAiError } from "../../lib/ai-error";
import * as api from "../../lib/api";
import { type AppLocale, appLocale, changeLocale } from "../../lib/locale";
import { logError } from "../../stores/error-log-store";
import { type AIProvider, useSettingsStore, type WebSearchMode } from "../../stores/settings-store";
import { useSpeechStore } from "../../stores/speech-store";
import { useUIStore } from "../../stores/ui-store";
import { Button } from "../../ui/Button";
import { Popover, Slider, Switch } from "../../ui/Controls";
import { Input, Label, Select } from "../../ui/Field";
import { Icon, type IconName } from "../../ui/Icon";
import { Reveal } from "../../ui/Motion";
import { confirm, Dialog } from "../../ui/Overlay";
import { Eyebrow, PageDescription, PageTitle, PanelDescription, PanelTitle } from "../../ui/Page";
import { PAGE_SCROLLBAR } from "../../ui/Scrollbars";
import { toast } from "../../ui/Toast";

type Tab = "general" | "ai" | "speech";
type Appearance = "light" | "dark" | "system";
type ConnectionState = "idle" | "success" | "warning" | "error";
const ts = (key: string, values?: Record<string, unknown>) => t(`settings.${key}`, values);
const AI_PROVIDERS: { value: AIProvider; label: string }[] = [
  { value: "openai", label: "OpenAI" },
  { value: "anthropic", label: "Anthropic" },
  { value: "gemini", label: "Google Gemini" },
];
const LOCALES: { value: AppLocale; label: string }[] = [
  { value: "zh", label: "中文" },
  { value: "en", label: "English" },
];
const APPEARANCES: { value: Appearance; label: string; side: string; block: string; paper: string }[] = [
  { value: "light", label: "浅色", side: "#e4e4e8", block: "#f0f0f2", paper: "#ffffff" },
  { value: "dark", label: "深色", side: "#26262d", block: "#33333c", paper: "#101014" },
  { value: "system", label: "跟随系统", side: "#e4e4e8", block: "#f0f0f2", paper: "#ffffff" },
];
const AUTO_SAVE_MIN_MS = 300;
const AUTO_SAVE_MAX_MS = 5000;
const AUTO_SAVE_STEP_MS = 100;
/** 配置变化后等这么久再静默拉取模型列表，避免逐字输入时反复请求。 */
const MODEL_FETCH_DELAY_MS = 500;
const SPEECH_DOC = "https://platform.openai.com/docs/api-reference/audio/createTranscription";
const message = (error: unknown) => String((error as Error)?.message || error);

function SectionTitle(props: { icon?: IconName; title: string; description?: string }) {
  return (
    <View>
      <View class="flex-row items-center gap-2">
        {props.icon ? <Icon name={props.icon} size={16} color="app-text" /> : null}
        <Text class="text-sm font-semibold text-app-text">{props.title}</Text>
      </View>
      {props.description ? <Text class="mt-1 text-xs leading-5 text-app-text-muted">{props.description}</Text> : null}
    </View>
  );
}

function Radio(props: { checked: boolean; title: string; note?: string; onPress: () => void }) {
  return (
    <BaseButton selected={props.checked} accessibilityLabel={props.title} onPress={props.onPress} class="min-w-0 flex-1 flex-row items-center gap-2 focus:outline-2 focus:outline-app-accent">
      <View class={`size-3 items-center justify-center rounded-full border bg-app-surface ${props.checked ? "border-app-text" : "border-app-text-muted"}`}>
        {props.checked ? <View class="size-1.5 rounded-full bg-app-text" /> : null}
      </View>
      <Text class="text-sm font-medium text-app-text">{props.title}</Text>
      {props.note ? <Text class="ml-auto text-xs text-app-text-muted">{props.note}</Text> : null}
    </BaseButton>
  );
}

function SearchSettings() {
  const s = () => useSettingsStore();
  const set = useSettingsStore.getState();
  const testing = signal<WebSearchMode | null>(null);
  const result = signal<{ id: WebSearchMode; message: string; ok: boolean } | null>(null);
  let revision = 0;
  const clearTest = () => {
    revision++;
    result.set(null);
  };
  const test = async (id: WebSearchMode) => {
    const current = ++revision;
    testing.set(id);
    result.set(null);
    try {
      const found = await api.aiTestSearch({ ...api.getAIConfig(), webSearchMode: id });
      if (current === revision) result.set({ id, ok: true, message: ts("webSearch.testSuccess", { count: found.results.length }) });
    } catch (error) {
      if (current === revision) result.set({ id, ok: false, message: message(error) });
    } finally {
      testing.set(null);
    }
  };
  const choose = (id: WebSearchMode) => {
    clearTest();
    set.setWebSearchMode(id);
  };
  const radio = (id: WebSearchMode, title: string) => <Radio checked={s().webSearchMode === id} title={title} note={s().webSearchMode === id ? ts("webSearch.active") : undefined} onPress={() => choose(id)} />;
  const basic: { id: WebSearchMode; title: () => string }[] = [
    { id: "off", title: () => ts("webSearch.off") },
    { id: "native", title: () => ts("webSearch.native") },
    { id: "free", title: () => "DuckDuckGo" },
    { id: "bing", title: () => "Bing" },
    { id: "google", title: () => "Google" },
    { id: "baidu", title: () => ts("webSearch.baidu") },
  ];
  type FieldSpec = { label: () => string; value: () => string; update: (value: string) => void; placeholder: () => string; secret?: boolean };
  const key = (value: () => string, update: (v: string) => void, placeholder: string): FieldSpec => ({ label: () => "API Key", value, update, placeholder: () => placeholder, secret: true });
  const url = (value: () => string, update: (v: string) => void, placeholder: string): FieldSpec => ({ label: () => ts("webSearch.baseUrl"), value, update, placeholder: () => placeholder });
  const model = (value: () => string, update: (v: string) => void, placeholder: () => string): FieldSpec => ({ label: () => ts("webSearch.model"), value, update, placeholder });
  const services: { id: WebSearchMode; title: () => string; hint: string; ready: () => boolean; fields: FieldSpec[] }[] = [
    { id: "tavily", title: () => "Tavily", hint: "tavilyHint", ready: () => !!s().tavilyApiKey.trim(), fields: [key(() => s().tavilyApiKey, set.setTavilyApiKey, "tvly-...")] },
    {
      id: "grok",
      title: () => "Grok · xAI",
      hint: "grokHint",
      ready: () => !!s().grokApiKey.trim(),
      fields: [url(() => s().grokBaseURL, set.setGrokBaseURL, "https://api.x.ai/v1"), model(() => s().grokModel, set.setGrokModel, () => "grok-4.7"), key(() => s().grokApiKey, set.setGrokApiKey, "xai-...")],
    },
    {
      id: "doubao",
      title: () => ts("webSearch.doubao"),
      hint: "doubaoHint",
      ready: () => !!s().doubaoApiKey.trim() && !!s().doubaoModel.trim(),
      fields: [
        url(() => s().doubaoBaseURL, set.setDoubaoBaseURL, "https://ark.cn-beijing.volces.com/api/v3"),
        model(() => s().doubaoModel, set.setDoubaoModel, () => ts("webSearch.doubaoModelPlaceholder")),
        key(() => s().doubaoApiKey, set.setDoubaoApiKey, "ARK API Key"),
      ],
    },
    {
      id: "deepseek",
      title: () => ts("webSearch.deepseekNative"),
      hint: "deepseekHint",
      ready: () => !!s().deepseekApiKey.trim(),
      fields: [
        url(() => s().deepseekBaseURL, set.setDeepseekBaseURL, "https://api.deepseek.com/anthropic/v1"),
        model(() => s().deepseekModel, set.setDeepseekModel, () => "deepseek-v4-flash"),
        key(() => s().deepseekApiKey, set.setDeepseekApiKey, "sk-..."),
      ],
    },
    {
      id: "deepseek-api",
      title: () => ts("webSearch.deepseekDirect"),
      hint: "deepseekApiHint",
      ready: () => !!s().deepseekApiKey.trim(),
      fields: [url(() => s().deepseekSearchURL, set.setDeepseekSearchURL, "https://api.deepseek.com/v1/tools"), key(() => s().deepseekApiKey, set.setDeepseekApiKey, "sk-...")],
    },
  ];
  const isBasic = (id: WebSearchMode) => basic.some((item) => item.id === id);
  const status = (id: (r: WebSearchMode) => boolean) => (
    <If when={result() && id(result()!.id)}>
      <Text class={`mt-2 text-xs leading-5 ${result()?.ok ? "text-app-text-secondary" : "text-destructive"}`}>{result()?.message ?? ""}</Text>
    </If>
  );
  return (
    <View accessibilityLabel={ts("webSearch.title")} class="gap-4">
      <SectionTitle icon="globe" title={ts("webSearch.title")} description={ts("webSearch.description")} />
      <View class="rounded-xl border border-app-border bg-app-bg p-4">
        <View class="grid grid-cols-3 gap-x-4 gap-y-3">
          <Each of={basic}>{(item) => radio(item().id, item().title())}</Each>
        </View>
        <Text class="mt-3 text-xs leading-5 text-app-text-muted">{ts("webSearch.basicHint")}</Text>
        <If when={!["off", "native"].includes(s().webSearchMode) && isBasic(s().webSearchMode)}>
          <Button variant="outline" size="sm" class="mt-3 self-start" disabled={!!testing()} onPress={() => void test(s().webSearchMode)}>
            {testing() ? ts("webSearch.testing") : ts("webSearch.test")}
          </Button>
        </If>
        {status(isBasic)}
      </View>
      <View class="gap-3">
        <Each of={services}>
          {(service) => (
            <View class={`min-w-0 rounded-xl border p-4 ${s().webSearchMode === service().id ? "border-app-accent bg-app-accent-soft/40" : "border-app-border bg-app-bg"}`}>
              <View class="flex-row items-center justify-between gap-2">
                {radio(service().id, service().title())}
                <Button size="sm" variant="outline" disabled={!!testing() || !service().ready()} onPress={() => void test(service().id)}>
                  {testing() === service().id ? ts("webSearch.testing") : ts("webSearch.test")}
                </Button>
              </View>
              <Text class="mt-1 text-xs leading-5 text-app-text-muted">{ts(`webSearch.${service().hint}`)}</Text>
              <View class="mt-3 flex-row gap-3">
                <Each of={service().fields}>
                  {(field) => (
                    <View class="min-w-0 flex-1">
                      <Text class="text-xs text-app-text-muted">{field().label()}</Text>
                      <Input
                        secret={field().secret}
                        label={`${service().title()} ${field().label()}`}
                        value={field().value()}
                        placeholder={field().placeholder()}
                        onChange={(value) => {
                          clearTest();
                          field().update(value);
                        }}
                      />
                    </View>
                  )}
                </Each>
              </View>
              {status((id) => id === service().id)}
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}

/** 「数据与备份」：导出 zip / 从 zip 恢复（恢复后强制重启）。 */
function BackupPanel() {
  const creating = signal(false);
  const restoring = signal(false);
  const restored = signal<api.RestoreResult | null>(null);
  const tb = (key: string, values?: Record<string, unknown>) => ts(`backup.${key}`, values);
  const create = async () => {
    creating.set(true);
    try {
      const path = await api.backupCreate();
      if (path) toast.success(tb("created", { path }));
    } catch (error) {
      logError(tb("createFailed"), message(error));
    } finally {
      creating.set(false);
    }
  };
  const restore = async () => {
    if (!(await confirm({ title: tb("restoreConfirmTitle"), description: tb("restoreConfirmBody"), confirmLabel: tb("restore"), cancelLabel: t("common.cancel") }))) return;
    restoring.set(true);
    try {
      const result = await api.backupRestore();
      if (!result) return;
      if (result.settings) api.applyLocalSettings(result.settings);
      restored.set(result);
    } catch (error) {
      logError(tb("restoreFailed"), message(error));
    } finally {
      restoring.set(false);
    }
  };
  return (
    <View class="gap-2 border-t border-app-border pt-5">
      <SectionTitle icon="database" title={tb("title")} description={tb("description")} />
      <View class="flex-row flex-wrap gap-2">
        <Button size="sm" variant="outline" icon={creating() ? "loaderCircle" : "archive"} disabled={creating() || restoring()} onPress={() => void create()}>
          {creating() ? tb("creating") : tb("create")}
        </Button>
        <Button size="sm" variant="outline" icon={restoring() ? "loaderCircle" : "rotateCcw"} disabled={creating() || restoring()} onPress={() => void restore()}>
          {restoring() ? tb("restoring") : tb("restore")}
        </Button>
      </View>
      {/* 恢复后数据库要在重启时替换，不给“稍后”：半恢复状态下继续用会写坏旧库。 */}
      <Dialog
        alert
        open={!!restored()}
        title={tb("restoredTitle")}
        description={restored() ? tb("restoredBody", { createdAt: new Date(restored()!.manifest.createdAt).toLocaleString(), version: restored()!.manifest.appVersion, safety: restored()!.safetyBackup }) : ""}
        closeLabel={tb("restartNow")}
        onClose={() => undefined}
        footer={
          <Button variant="primary" onPress={() => void api.appRestart()}>
            {tb("restartNow")}
          </Button>
        }
      />
    </View>
  );
}

function GeneralPage() {
  const ui = () => useUIStore();
  const s = () => useSettingsStore();
  return (
    <Reveal class="gap-6">
      <View class="gap-3">
        <View>
          <PanelTitle>外观</PanelTitle>
          <PanelDescription>应用界面的显示方式，简历纸张始终保持原有排版。</PanelDescription>
        </View>
        <View accessibilityLabel="应用外观" class="flex-row gap-3">
          <Each of={APPEARANCES}>
            {(item) => (
              <BaseButton
                testID={`appearance-${item().value}`}
                selected={ui().theme === item().value}
                accessibilityLabel={item().label}
                onPress={() => useUIStore.getState().setTheme(item().value)}
                class="flex-1 gap-2.5 rounded-lg border border-app-border bg-app-surface p-2.5 selected:border-app-accent focus:outline-2 focus:outline-app-accent"
              >
                {/* 缩略图画的是浅/深色界面的示意，颜色固定，不随当前外观变化。 */}
                <View class="h-[62px] flex-row overflow-hidden rounded-[5px] border border-black/7" style={{ backgroundColor: item().paper }}>
                  {item().value === "system" ? <View class="absolute inset-y-0 right-0 w-1/2 bg-[#141418]" /> : null}
                  <View class="w-[26%]" style={{ backgroundColor: item().side }} />
                  <View class="mx-2.5 my-[11px] h-[17px] flex-1 rounded-[3px]" style={{ backgroundColor: item().block }} />
                </View>
                <View class="flex-row items-center justify-between">
                  <Text class="text-xs text-app-text">{item().label}</Text>
                  <View class={`size-3.5 items-center justify-center rounded-full border ${ui().theme === item().value ? "border-app-accent bg-app-accent" : "border-app-border"}`}>
                    {ui().theme === item().value ? <Icon name="check" size={10} color="app-inverse" /> : null}
                  </View>
                </View>
              </BaseButton>
            )}
          </Each>
        </View>
      </View>
      <View accessibilityLabel={ts("general")} class="flex-row flex-wrap items-center gap-x-6 gap-y-4 rounded-xl border border-app-border p-4">
        <View class="flex-row items-center gap-4">
          <Text class="text-sm text-app-text">{ts("language")}</Text>
          <Select icon="globe" label={ts("language")} value={appLocale()} options={LOCALES} onChange={changeLocale} />
        </View>
        <View class="flex-row items-center gap-2">
          <Text class="text-sm text-app-text">{ts("editorTab.autoSave")}</Text>
          <Switch label={ts("editorTab.autoSave")} checked={s().autoSave} onChange={(value) => useSettingsStore.getState().setAutoSave(value)} />
        </View>
        <View class="flex-row items-center gap-2">
          <Text class="text-sm text-app-text">{ts("editorTab.autoSaveInterval")}</Text>
          <Text class="min-w-10 text-sm text-app-text tabular-nums">{`${(s().autoSaveInterval / 1000).toFixed(1)} s`}</Text>
          <Slider class="w-24" label={ts("editorTab.autoSaveInterval")} disabled={!s().autoSave} value={s().autoSaveInterval} min={AUTO_SAVE_MIN_MS} max={AUTO_SAVE_MAX_MS} step={AUTO_SAVE_STEP_MS} onChange={(value) => useSettingsStore.getState().setAutoSaveInterval(value)} />
        </View>
      </View>
      <SearchSettings />
      <BackupPanel />
    </Reveal>
  );
}

function SpeechPage() {
  const config = () => useSpeechStore().config;
  const update = useSpeechStore.getState().update;
  const field = (label: string, key: keyof ReturnType<typeof config>, placeholder: string, options: { wide?: boolean; secret?: boolean; name?: string } = {}) => (
    <View class={options.wide ? "w-full" : "min-w-0 flex-1 basis-[45%]"}>
      <Text class="text-sm text-app-text">{label}</Text>
      <Input label={options.name ?? label} secret={options.secret} value={config()[key]} placeholder={placeholder} onChange={(value) => update({ [key]: value })} />
    </View>
  );
  return (
    <Reveal testID="speech-settings" class="gap-5">
      <Text class="text-xs leading-6 text-app-text-muted">
        导入录音后，点击转写才会发送到你配置的服务。支持 OpenAI 音频转写协议，也可使用本机运行的兼容 Whisper 服务。导入、播放和手动粘贴文字稿无需服务。
      </Text>
      <View class="flex-row flex-wrap gap-4">
        {field("服务地址", "baseUrl", "https://api.openai.com/v1 或 http://127.0.0.1:8000/v1", { wide: true, name: "语音服务地址" })}
        {field("API Key", "apiKey", "本地服务可留空", { secret: true, name: "语音服务 API Key" })}
        {field("识别模型", "model", "whisper-1", { name: "语音识别模型" })}
        {field("录音语言（可选）", "language", "留空自动识别；中文填 zh")}
        {field("FFmpeg 路径（可选）", "ffmpegPath", "留空自动查找已安装的 ffmpeg", { name: "FFmpeg 路径" })}
      </View>
      <View class="gap-2 rounded-xl border border-app-border bg-app-surface-muted p-4">
        <Text class="text-xs leading-6 text-app-text-muted">原始录音保存在本机并随数据备份。支持 MP3、M4A、WAV、MP4、WEBM、OGG、FLAC，单个最大 250 MB。</Text>
        <Text class="text-xs leading-6 text-app-text-muted">超过 24 MB 的录音会使用已安装的 FFmpeg 压缩并按 15 分钟分段，依次转写。缺少 FFmpeg 时仍可导入原件、播放和手动补充文字稿。</Text>
        <Text class="text-xs leading-6 text-app-text-muted">配置自动保存在本机。第三方服务由你自行开通；兼容服务需要支持 POST /audio/transcriptions 与 JSON 文字响应。</Text>
        <BaseButton onPress={() => void openUrl(SPEECH_DOC)} class="self-start focus:outline-2 focus:outline-app-accent">
          <Text class="text-xs leading-6 text-app-text-muted underline underline-offset-4">查看官方转写接口文档 ↗</Text>
        </BaseButton>
      </View>
    </Reveal>
  );
}

function ModelRow(props: { model: string; checked: boolean; box?: boolean; onPress: () => void }) {
  return (
    <BaseButton selected={props.checked} onPress={props.onPress} class="flex-row items-center gap-2 rounded-sm px-2 py-1.5 hover:bg-app-hover selected:bg-app-surface-muted focus:outline-2 focus:outline-app-accent">
      <View class={`size-4 items-center justify-center rounded ${props.box ? `border ${props.checked ? "border-app-accent bg-app-accent" : "border-app-border"}` : ""}`}>
        {props.checked ? <Icon name="check" size={props.box ? 12 : 16} color={props.box ? "app-inverse" : "app-text"} /> : null}
      </View>
      <Text class="min-w-0 flex-1 truncate text-sm text-app-text">{props.model}</Text>
    </BaseButton>
  );
}

function AiPage() {
  const s = () => useSettingsStore();
  const set = useSettingsStore.getState();
  const active = () => s().channels.find((c) => c.id === s().activeChannelId) || null;
  const patch = (change: Partial<{ name: string; provider: AIProvider; baseURL: string; apiKey: string; model: string }>) => {
    const id = useSettingsStore.getState().activeChannelId;
    if (id) set.updateChannel(id, change);
  };
  const showKey = signal(false);
  const modelOpen = signal(false);
  const modelSearch = signal("");
  const pickerOpen = signal(false);
  const pickerSearch = signal("");
  const renaming = signal<string | null>(null);
  const renameDraft = signal("");
  const fetched = signal<string[]>([]);
  const fetching = signal(false);
  const fetchedOnce = signal(false);
  const connection = signal<{ state: ConnectionState; message: string }>({ state: "idle", message: "" });
  const testingConnection = signal(false);
  const quota = signal<api.AiQuotaInfo | null>(null);
  const fetchingQuota = signal(false);
  const quotaError = signal("");
  let queried = "";

  const canQuery = () => Boolean(s().aiApiKey.trim() && s().aiBaseURL.trim());
  const signature = () => (canQuery() ? [s().aiProvider, s().aiBaseURL.trim(), s().aiApiKey.trim()].join("::") : "");
  const config = () => {
    const c = useSettingsStore.getState();
    return { provider: c.aiProvider, apiKey: c.aiApiKey.trim(), baseUrl: c.aiBaseURL.trim(), model: c.aiModel.trim(), webSearchMode: c.webSearchMode, tavilyApiKey: c.tavilyApiKey, grokApiKey: c.grokApiKey, grokBaseUrl: c.grokBaseURL, grokModel: c.grokModel };
  };
  const applyModels = (models: { id: string }[]) => {
    fetched.set([...new Set((models || []).map((m) => m.id).filter(Boolean))]);
    fetchedOnce.set(true);
  };
  const fetchQuota = async (silent = false) => {
    if (!canQuery()) {
      quota.set(null);
      quotaError.set("");
      return;
    }
    fetchingQuota.set(true);
    quotaError.set("");
    try {
      quota.set(await api.aiFetchQuota(config() as api.AIRequestConfig));
    } catch (error) {
      quota.set(null);
      if (!silent) quotaError.set(message(error));
    } finally {
      fetchingQuota.set(false);
    }
  };
  const fetchModels = async (silent = false) => {
    if (!canQuery()) {
      fetched.set([]);
      fetchedOnce.set(false);
      if (!silent) connection.set({ state: "error", message: ts("ai.apiKeyRequired") });
      return;
    }
    queried = signature();
    fetching.set(true);
    try {
      const models = (await api.aiListModels(config() as api.AIRequestConfig)) as { id: string }[];
      applyModels(models);
      if (!silent) connection.set({ state: "success", message: ts("ai.modelsUpdated", { count: models.length }) });
    } catch (error) {
      fetched.set([]);
      fetchedOnce.set(true);
      if (!silent) connection.set({ state: "error", message: (error as Error)?.message || ts("ai.connectionFailedGeneric") });
    } finally {
      fetching.set(false);
    }
  };
  const testConnection = async () => {
    if (!canQuery()) return connection.set({ state: "error", message: ts("ai.apiKeyRequired") });
    testingConnection.set(true);
    try {
      const result = (await api.aiTestConnection(config() as api.AIRequestConfig)) as { currentModel: string; currentModelAvailable: boolean; modelCount: number; models: { id: string }[] };
      applyModels(result.models || []);
      const missing = result.currentModel && !result.currentModelAvailable;
      connection.set({ state: missing ? "warning" : "success", message: ts(missing ? "ai.connectionSuccessModelMissing" : "ai.connectionSuccess", { count: result.modelCount }) });
      void fetchQuota(true);
    } catch (error) {
      connection.set({ state: "error", message: (error as Error)?.message || ts("ai.connectionFailedGeneric") });
    } finally {
      testingConnection.set(false);
    }
  };
  // 渠道的地址、密钥或协议变了：旧的模型列表、连接结果与额度作废，稍后静默重新拉取。
  let timer: ReturnType<typeof setTimeout> | undefined;
  effect(() => {
    const current = signature();
    clearTimeout(timer);
    if (current === queried) return;
    fetched.set([]);
    fetchedOnce.set(false);
    connection.set({ state: "idle", message: "" });
    quota.set(null);
    quotaError.set("");
    if (current) {
      timer = setTimeout(() => {
        void fetchModels(true);
        void fetchQuota(true);
      }, MODEL_FETCH_DELAY_MS);
    }
  });

  const available = () => [...new Set([s().aiModel, ...fetched()].filter(Boolean))];
  const matching = (query: string) => available().filter((m) => m.toLowerCase().includes(query.toLowerCase()));
  const favorites = () => active()?.models || [];
  const commitRename = () => {
    const id = renaming();
    if (id && renameDraft().trim()) set.updateChannel(id, { name: renameDraft().trim() });
    renaming.set(null);
  };
  const startRename = (id: string, name: string) => {
    renameDraft.set(name);
    renaming.set(id);
  };
  const tone = () => ({ idle: "", success: "bg-app-hover", warning: "bg-app-status-warning/10", error: "bg-app-status-danger/10" })[connection().state];
  const toneText = () => (connection().state === "error" ? "text-app-status-danger" : connection().state === "warning" ? "text-app-status-warning" : "text-app-text-secondary");

  return (
    <Reveal class="min-h-0 flex-1 flex-row">
      <View class="w-60 shrink-0 border-r border-app-border">
        <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 flex-1">
          <View class="gap-0.5 p-2">
            <Each of={s().channels} key={(channel) => channel.id}>
              {(channel) => (
                <View class={`flex-row items-center gap-1.5 rounded-md px-2 py-1.5 ${channel().id === s().activeChannelId ? "bg-app-accent/10" : "hover:bg-app-surface-muted"}`}>
                  <If
                    when={renaming() !== channel().id}
                    else={<Input autoFocus selectAll class="h-7 min-w-0 flex-1" label={ts("ai.channelRename")} value={renameDraft()} onChange={renameDraft.set} onSubmit={commitRename} onBlur={commitRename} onKeyPress={(key) => key === "Escape" && renaming.set(null)} />}
                  >
                    <BaseButton onPress={() => set.selectChannel(channel().id)} class="min-w-0 flex-1 focus:outline-2 focus:outline-app-accent">
                      <Text class={`text-[13px] leading-5 ${channel().id === s().activeChannelId ? "font-medium text-app-accent" : "text-app-text"}`}>{channel().name}</Text>
                    </BaseButton>
                    <Button variant="ghost" size="icon-xs" icon="penLine" label={ts("ai.channelRename")} class="size-7" onPress={() => startRename(channel().id, channel().name)} />
                    <Button variant="ghost" size="icon-xs" icon="x" label={ts("ai.channelDelete")} class="size-7" onPress={() => set.deleteChannel(channel().id)} />
                  </If>
                </View>
              )}
            </Each>
          </View>
        </Scroll>
        <View class="border-t border-app-border p-2">
          <Button testID="channel-add" size="sm" variant="outline" icon="plus" class="w-full" onPress={() => set.addChannel("")}>
            {ts("ai.channelAdd")}
          </Button>
        </View>
      </View>
      <Scroll scrollbar={PAGE_SCROLLBAR} class="min-h-0 max-w-[800px] min-w-0 flex-1">
        <If when={active()} else={<View class="p-10"><Text class="text-center text-sm text-app-text-muted">{ts("ai.channelNone")}</Text></View>}>
          {(channel) => (
            <View class="gap-4 p-5">
              <View class="gap-1.5">
                <Label>{ts("ai.channelName")}</Label>
                <Input label={ts("ai.channelName")} value={channel().name} placeholder={ts("ai.channelNamePlaceholder")} onChange={(name) => patch({ name })} />
              </View>
              <View class="gap-2">
                <Label>{ts("ai.baseURL")}</Label>
                <Input testID="channel-base-url" label={ts("ai.baseURL")} value={channel().baseURL} placeholder="https://api.openai.com/v1" onChange={(baseURL) => patch({ baseURL })} />
              </View>
              <View class="gap-2">
                <Label>{ts("ai.apiKey")}</Label>
                <View class="justify-center">
                  <Input testID="channel-api-key" trailingSpace secret={!showKey()} label={ts("ai.apiKey")} value={channel().apiKey} placeholder={ts("ai.apiKeyPlaceholder")} onChange={(apiKey) => patch({ apiKey })} />
                  <Button variant="ghost" size="icon-xs" icon={showKey() ? "eyeOff" : "eye"} label={ts("ai.apiKey")} class="absolute right-2" onPress={() => showKey.update((value) => !value)} />
                </View>
                <Text class="text-xs text-app-text-muted">{ts("ai.apiKeyHint")}</Text>
              </View>
              <View class="gap-2">
                <Label>{ts("ai.protocol")}</Label>
                <Select label={ts("ai.protocol")} value={channel().provider} options={AI_PROVIDERS} onChange={(provider) => patch({ provider })} />
                <Text class="text-xs text-app-text-muted">{ts("ai.protocolHint")}</Text>
              </View>
              <View class="gap-2">
                <Label>{ts("ai.defaultModel")}</Label>
                <Popover
                  open={modelOpen()}
                  onOpenChange={(open) => {
                    modelOpen.set(open);
                    modelSearch.set("");
                    if (open && canQuery() && !fetchedOnce() && !fetching()) void fetchModels(true);
                  }}
                  class="w-[420px] p-0"
                  trigger={
                    <Button variant="outline" trailingIcon="chevronsUpDown" class="w-full justify-between">
                      {s().aiModel || ts("ai.modelPlaceholder")}
                    </Button>
                  }
                >
                  <View class="border-b border-app-border p-2">
                    <Input plain autoFocus class="h-8" value={modelSearch()} placeholder={t("common.search")} onChange={modelSearch.set} />
                  </View>
                  <Scroll class="max-h-48">
                    <View class="p-1">
                      <If when={fetching()}>
                        <Text class="py-4 text-center text-sm text-app-text-muted">{t("common.loading")}</Text>
                      </If>
                      <If when={!fetching() && fetchedOnce() && matching(modelSearch()).length === 0}>
                        <Text class="py-3 text-center text-xs text-app-text-muted">{ts("ai.noModelsFound")}</Text>
                      </If>
                      <Each of={matching(modelSearch())}>
                        {(model) => (
                          <ModelRow
                            model={model()}
                            checked={s().aiModel === model()}
                            onPress={() => {
                              patch({ model: model() });
                              modelOpen.set(false);
                            }}
                          />
                        )}
                      </Each>
                    </View>
                  </Scroll>
                  <View class="border-t border-app-border p-2">
                    <Input class="h-8" label={ts("ai.defaultModel")} value={s().aiModel} placeholder={ts("ai.modelPlaceholder")} onChange={(model) => patch({ model })} onSubmit={() => modelOpen.set(false)} />
                  </View>
                </Popover>
              </View>
              <View class="gap-2">
                <View class="flex-row items-center justify-between">
                  <Label>{ts("ai.modelListTitle")}</Label>
                  <Button size="sm" variant="outline" icon="plus" disabled={available().length === 0} onPress={() => pickerOpen.set(true)}>
                    {ts("ai.modelListEdit")}
                  </Button>
                </View>
                <Text class="text-xs text-app-text-muted">{ts("ai.modelListHint")}</Text>
                <If
                  when={favorites().length > 0}
                  else={<View class="rounded-lg border border-dashed border-app-border px-3 py-4"><Text class="text-center text-xs text-app-text-muted">{available().length === 0 ? ts("ai.modelListEmpty") : ts("ai.modelListNone")}</Text></View>}
                >
                  <View class="flex-row flex-wrap gap-1.5">
                    <Each of={favorites()}>
                      {(model) => (
                        <View class="max-w-full flex-row items-center gap-1 rounded-full border border-app-border bg-app-surface-muted/60 py-1 pr-1.5 pl-3">
                          <Text class="shrink truncate text-xs text-app-text">{model()}</Text>
                          <BaseButton
                            accessibilityLabel={ts("ai.modelListRemove")}
                            onPress={() => set.toggleChannelModel(channel().id, model())}
                            class="size-4 shrink-0 items-center justify-center rounded-full hover:bg-app-surface-muted focus:outline-2 focus:outline-app-accent"
                          >
                            <Icon name="x" size={12} color="app-text-muted" />
                          </BaseButton>
                        </View>
                      )}
                    </Each>
                  </View>
                </If>
              </View>
              <View class="gap-3 rounded-lg border border-app-border bg-app-surface-muted/60 p-3">
                <Text class="text-xs text-app-text-muted">{ts("ai.connectionHint")}</Text>
                <View class="flex-row flex-wrap gap-2">
                  <Button size="sm" variant="outline" icon={fetching() ? "loaderCircle" : "refreshCw"} disabled={!canQuery() || fetching() || testingConnection()} onPress={() => void fetchModels()}>
                    {fetching() ? ts("ai.fetchingModels") : ts("ai.fetchModels")}
                  </Button>
                  <Button testID="channel-quota" size="sm" variant="outline" icon={fetchingQuota() ? "loaderCircle" : "chartColumn"} disabled={!canQuery() || fetchingQuota()} onPress={() => void fetchQuota(false)}>
                    {fetchingQuota() ? "查询额度中…" : "刷新额度"}
                  </Button>
                  <Button testID="channel-test" size="sm" variant="primary" icon={testingConnection() ? "loaderCircle" : "plugZap"} disabled={!canQuery() || testingConnection() || fetching()} onPress={() => void testConnection()}>
                    {testingConnection() ? ts("ai.testingConnection") : ts("ai.testConnection")}
                  </Button>
                </View>
                <If when={connection().state !== "idle"}>
                  <View class={`flex-row items-start gap-2 rounded-md px-3 py-2 ${tone()}`}>
                    <Icon name={connection().state === "success" ? "circleCheck" : "circleAlert"} size={14} color={connection().state === "error" ? "app-status-danger" : connection().state === "warning" ? "app-status-warning" : "app-text-secondary"} />
                    <View class="min-w-0 flex-1">
                      {connection().state === "error" ? <Text class={`mb-1 text-xs font-medium ${toneText()}`}>{t(`errors.hint.${classifyAiError(connection().message)}`)}</Text> : null}
                      <Text class={`text-xs leading-relaxed ${toneText()}`}>{connection().message}</Text>
                    </View>
                  </View>
                </If>
                <If when={quota() || quotaError()}>
                  <View class="gap-2 rounded-md border border-app-border bg-app-surface p-3">
                    <View class="flex-row items-center justify-between gap-2">
                      <Text class="text-xs font-semibold text-app-text">订阅额度 / 余额</Text>
                      <If when={quota()}>
                        <Text class="text-[11px] font-medium text-app-accent">{quota()!.summary}</Text>
                      </If>
                    </View>
                    <If when={quotaError()}>
                      <Text class="text-xs text-app-status-danger">{quotaError()}</Text>
                    </If>
                    <If when={quota() && quota()!.windows.length > 0}>
                      <View class="gap-2">
                        <Each of={quota()!.windows}>
                          {(win) => (
                            <View class="gap-1">
                              <View class="flex-row items-center justify-between gap-2">
                                <Text class="text-[11px] text-app-text-secondary">{win().label}</Text>
                                <Text class="text-[11px] text-app-text tabular-nums">{win().valueText}</Text>
                              </View>
                              <If when={win().usedPercent !== null}>
                                <View class="h-1.5 overflow-hidden rounded-full bg-app-border">
                                  <View
                                    class={`h-full rounded-full ${(win().usedPercent ?? 0) >= 90 ? "bg-app-status-danger" : (win().usedPercent ?? 0) >= 75 ? "bg-app-status-warning" : "bg-app-accent"}`}
                                    style={{ width: `${Math.min(100, Math.max(2, win().usedPercent ?? 0))}%` }}
                                  />
                                </View>
                              </If>
                              <If when={win().resetAt}>
                                <Text class="text-[10px] text-app-text-muted">{`重置时间：${win().resetAt}`}</Text>
                              </If>
                            </View>
                          )}
                        </Each>
                      </View>
                    </If>
                    <If when={quota()?.note}>
                      <Text class="text-[11px] leading-5 text-app-text-muted">{quota()!.note!}</Text>
                    </If>
                  </View>
                </If>
              </View>
              <Dialog
                open={pickerOpen()}
                width={420}
                title={ts("ai.modelPickerTitle")}
                description={ts("ai.modelPickerHint")}
                closeLabel={ts("ai.modelPickerDone")}
                onClose={() => {
                  pickerOpen.set(false);
                  pickerSearch.set("");
                }}
                footer={
                  <View class="flex-1 flex-row items-center justify-between">
                    <Text class="text-xs text-app-text-muted">{ts("ai.modelListSelected", { count: favorites().length })}</Text>
                    <View class="flex-row items-center gap-2">
                      <If when={favorites().length > 0}>
                        <Button size="sm" variant="ghost" onPress={() => set.setChannelModels(channel().id, [])}>
                          {ts("ai.modelListClear")}
                        </Button>
                      </If>
                      <Button size="sm" variant="primary" onPress={() => pickerOpen.set(false)}>
                        {ts("ai.modelPickerDone")}
                      </Button>
                    </View>
                  </View>
                }
              >
                <Input plain class="h-8" value={pickerSearch()} placeholder={t("common.search")} onChange={pickerSearch.set} />
                <Scroll class="max-h-[360px]">
                  <View class="gap-0.5">
                    <If when={matching(pickerSearch()).length === 0}>
                      <Text class="py-6 text-center text-xs text-app-text-muted">{ts("ai.noModelsFound")}</Text>
                    </If>
                    <Each of={matching(pickerSearch())}>{(model) => <ModelRow box model={model()} checked={favorites().includes(model())} onPress={() => set.toggleChannelModel(channel().id, model())} />}</Each>
                  </View>
                </Scroll>
              </Dialog>
            </View>
          )}
        </If>
      </Scroll>
    </Reveal>
  );
}

const TABS: { value: Tab; icon: IconName; label: () => string; description: string }[] = [
  { value: "general", icon: "slidersHorizontal", label: () => ts("general"), description: "调整应用外观、编辑偏好、搜索与备份。" },
  { value: "ai", icon: "sparkles", label: () => ts("ai.channelsTab"), description: "选择服务渠道，配置模型与连接。" },
  { value: "speech", icon: "audioLines", label: () => "语音转写", description: "将面试录音转换为可校对的复盘素材。" },
];

/** 设置工作区：占满窗口，左侧分区导航，右侧当前分区。修改即时保存在本机。 */
export function Settings() {
  const tab = (): Tab => (TABS.some((item) => item.value === useUIStore().settingsTab) ? (useUIStore().settingsTab as Tab) : "general");
  const current = () => TABS.find((item) => item.value === tab())!;
  const close = () => useUIStore.getState().closeModal();
  return (
    <View testID="settings" class="absolute inset-0 flex-row bg-app-sidebar">
      <View desktop={{ windowDrag: true }} class="w-(--sidebar-width) shrink-0 px-2.5 pb-2.5 pt-11">
        <Button variant="ghost" size="sm" icon="arrowLeft" class="mb-4 justify-start self-start" onPress={close}>
          返回应用
        </Button>
        <Text class="mx-2.5 mt-[13px] mb-[7px] text-[10px] font-semibold tracking-[1.1px] text-app-text-muted">SETTINGS</Text>
        <View class="gap-[3px]">
          <Each of={TABS}>
            {(item) => (
              <BaseButton
                selected={tab() === item().value}
                onPress={() => useUIStore.getState().setSettingsTab(item().value)}
                class="h-[34px] flex-row items-center gap-2 rounded-[7px] px-2.5 hover:bg-app-hover selected:bg-app-selection focus:outline-2 focus:outline-app-accent"
              >
                <Icon name={item().icon} size={15} color={tab() === item().value ? "app-accent" : "app-text-secondary"} />
                <Text class={`text-xs font-medium ${tab() === item().value ? "text-app-text" : "text-app-text-secondary"}`}>{item().label()}</Text>
              </BaseButton>
            )}
          </Each>
        </View>
        <View class="mt-auto px-3 py-4"><Text class="text-[10px] text-app-text-muted">Resumer · 本机偏好设置</Text></View>
      </View>
      <View class="min-w-0 flex-1 overflow-hidden rounded-tl-[14px] bg-app-bg">
        <View class="mx-auto w-full max-w-[1000px] shrink-0 px-6 pt-12 pb-5">
          <Eyebrow>SETTINGS</Eyebrow>
          <PageTitle>{current().label()}</PageTitle>
          <PageDescription>{current().description}</PageDescription>
        </View>
        <If when={tab() === "ai"} else={
          <Scroll scrollbar={PAGE_SCROLLBAR} class="mx-auto min-h-0 w-full max-w-[1000px] flex-1">
            <View class="p-6">
              <If when={tab() === "general"} else={<SpeechPage />}>
                <GeneralPage />
              </If>
            </View>
          </Scroll>
        }>
          <AiPage />
        </If>
        <View class="shrink-0 flex-row items-center justify-between border-t border-app-border px-6 py-3">
          <Text class="text-[11px] text-app-text-muted">{ts("savedLocally")}</Text>
          <Button testID="settings-done" size="sm" onPress={close}>
            {t("common.done")}
          </Button>
        </View>
      </View>
    </View>
  );
}
