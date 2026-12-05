import { effect, Scroll, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import * as api from "../../lib/api";
import { useJournalStore } from "../../stores/journal-store";
import { useSettingsStore } from "../../stores/settings-store";
import { useUIStore } from "../../stores/ui-store";
import { Button, Segments } from "../../ui/Button";
import { Input, Select, Textarea } from "../../ui/Field";
import { Icon } from "../../ui/Icon";
import { Dialog } from "../../ui/Overlay";
import { PAGE_SCROLLBAR } from "../../ui/Scrollbars";
import { toast } from "../../ui/Toast";

export type IntakeMode = "boss-helper" | "capture" | "mail";

const describe = (error: unknown) => String((error as Error)?.message || error);

const IMAP_PRESETS: { label: string; host: string; port: number }[] = [
  { label: "QQ 邮箱", host: "imap.qq.com", port: 993 },
  { label: "163 邮箱", host: "imap.163.com", port: 993 },
  { label: "126 邮箱", host: "imap.126.com", port: 993 },
  { label: "Gmail", host: "imap.gmail.com", port: 993 },
  { label: "Outlook", host: "outlook.office365.com", port: 993 },
];

const STATUS_LABELS: Record<string, string> = {
  submitted: "已投递",
  screening: "筛选中",
  interview: "面试中",
  offer: "已录用",
  rejected: "已结束",
  declined: "已婉拒",
  ghosted: "无回音",
};

/**
 * 零表单智能入库与同步弹窗：
 * 1) Boss直聘助手（Ocyss/boss-helper）：自动检测本机安装状态，已安装一键同步数据，未安装引导安装；
 * 2) 截图 / 粘贴文本（Boss直聘、实习僧、智联、脉脉、猎聘、HR 微信、邮件）一步提取并自动归并；
 * 3) 纯本机 IMAP 只读邮箱同步（自动抓取面试/笔试/Offer/拒信邮件，勾选后一键入库）。
 */
export function SmartIntakeDialog(props: {
  open: boolean;
  initialMode: IntakeMode;
  resumes: { id: string; title: string }[];
  onClose: () => void;
  onCommitted: (applicationId?: string) => void;
}) {
  const mode = signal<IntakeMode>(props.initialMode);

  // ── 模式 0：Ocyss/boss-helper 对接 ──
  const bhLoading = signal(false);
  const bhSyncing = signal(false);
  const bhStatus = signal<api.BossHelperStatus | null>(null);
  const bhSummary = signal("");

  // ── 模式 1：截图 / 文本入库 ──
  const rawText = signal("");
  const imageName = signal("");
  const imageBase64 = signal("");
  const imageMime = signal("image/png");
  const parsing = signal(false);
  const committing = signal(false);
  const parsed = signal<api.SmartIntakeParseResult | null>(null);
  const mergeTarget = signal(true);
  const selectedResumeId = signal("");

  // ── 模式 2：本机 IMAP 邮箱同步 ──
  const imap = signal<api.ImapConfig>(api.loadImapConfig());
  const days = signal("14");
  const testingMail = signal(false);
  const syncingMail = signal(false);
  const mailResult = signal<api.MailSyncResult | null>(null);
  const selectedMailIdx = signal<number[]>([]);
  const mailStatusText = signal("");

  const checkBossHelper = async () => {
    bhLoading.set(true);
    try {
      bhStatus.set(await api.bossHelperStatus());
    } catch (cause) {
      toast.error(describe(cause));
    } finally {
      bhLoading.set(false);
    }
  };

  effect(() => {
    if (!props.open) return;
    mode.set(props.initialMode);
    parsed.set(null);
    rawText.set("");
    imageName.set("");
    imageBase64.set("");
    mergeTarget.set(true);
    selectedResumeId.set(props.resumes.length === 1 ? props.resumes[0].id : "");
    imap.set(api.loadImapConfig());
    mailResult.set(null);
    selectedMailIdx.set([]);
    mailStatusText.set("");
    bhSummary.set("");
    void checkBossHelper();
  });

  const syncBossHelper = async () => {
    bhSyncing.set(true);
    bhSummary.set("");
    try {
      const res = await api.bossHelperSync();
      await useJournalStore.getState().hydrate();
      const created = res.created ?? 0;
      const updated = res.updated ?? 0;
      const scanned = res.scannedRecords ?? 0;
      if (scanned === 0) {
        bhSummary.set("未从扩展本地存储扫描到未压缩的投递记录；你也可以在 Boss-Helper 里导出 JSON/CSV 后点右侧「导入导出文件」。");
      } else {
        bhSummary.set(`同步完成：共扫描 ${scanned} 条，新增 ${created} 条，更新 ${updated} 条投递记录。`);
        toast.success(`已从 Boss-Helper 同步 ${created + updated} 条投递`);
        props.onCommitted();
      }
    } catch (cause) {
      const msg = describe(cause);
      bhSummary.set(msg);
      toast.error(msg);
    } finally {
      bhSyncing.set(false);
    }
  };

  const importBossHelperFile = async () => {
    bhSyncing.set(true);
    bhSummary.set("");
    try {
      const res = await api.bossHelperImportFile();
      if (res.cancelled) return;
      await useJournalStore.getState().hydrate();
      const created = res.created ?? 0;
      const updated = res.updated ?? 0;
      bhSummary.set(`文件导入完成：新增 ${created} 条，更新 ${updated} 条（共识别 ${res.scannedRecords ?? 0} 条）。`);
      toast.success(`已导入 ${created + updated} 条 Boss-Helper 记录`);
      props.onCommitted();
    } catch (cause) {
      const msg = describe(cause);
      bhSummary.set(msg);
      toast.error(msg);
    } finally {
      bhSyncing.set(false);
    }
  };

  const openBossHelperLink = (target: "chrome" | "releases" | "github") => {
    void api.bossHelperOpenInstallUrl(target).catch((cause) => toast.error(describe(cause)));
  };

  const ensureAiConfigured = () => {
    const s = useSettingsStore.getState();
    if (s.aiApiKey.trim() && s.aiBaseURL.trim()) return true;
    useUIStore.getState().setSettingsTab("ai");
    useUIStore.getState().openModal("settings");
    toast.error("请先配置 AI 渠道，再使用智能解析");
    return false;
  };

  const pickImage = async () => {
    try {
      const res = await api.intakePickImage();
      if (res.cancelled || !res.dataBase64) return;
      imageName.set(res.filename || "截图");
      imageBase64.set(res.dataBase64);
      imageMime.set(res.mimeType || "image/png");
    } catch (cause) {
      toast.error(describe(cause));
    }
  };

  const runParse = async () => {
    if (!rawText().trim() && !imageBase64()) {
      return toast.error("请先粘贴招聘/聊天文本，或选择一张截图");
    }
    if (!ensureAiConfigured()) return;
    parsing.set(true);
    try {
      const result = await api.intakeParseSmart({
        text: rawText().trim() || undefined,
        imageBase64: imageBase64() || undefined,
        imageMime: imageBase64() ? imageMime() : undefined,
      });
      parsed.set(result);
      mergeTarget.set(Boolean(result.matchedApplication));
    } catch (cause) {
      toast.error(describe(cause));
    } finally {
      parsing.set(false);
    }
  };

  const commitCapture = async () => {
    const current = parsed();
    if (!current) return;
    committing.set(true);
    try {
      const saved = await api.intakeCommitSmart({
        entry: current.extracted,
        targetApplicationId: mergeTarget() && current.matchedApplication ? current.matchedApplication.id : null,
        resumeId: selectedResumeId() || null,
      });
      await useJournalStore.getState().hydrate();
      toast.success(
        mergeTarget() && current.matchedApplication
          ? `已更新投递「${saved.company || "未命名"}」`
          : `已新增投递「${saved.company || "未命名"}」`,
      );
      props.onCommitted(saved.id);
      props.onClose();
    } catch (cause) {
      toast.error(describe(cause));
    } finally {
      committing.set(false);
    }
  };

  const updateImap = (patch: Partial<api.ImapConfig>) => {
    const next = { ...imap(), ...patch };
    imap.set(next);
    api.saveImapConfig(next);
  };

  const testImap = async () => {
    testingMail.set(true);
    mailStatusText.set("");
    try {
      api.saveImapConfig(imap());
      const res = await api.mailTestImap(imap());
      mailStatusText.set(`连接成功：收件箱共 ${res.totalMessages} 封邮件（只读模式）`);
      toast.success("邮箱连接成功");
    } catch (cause) {
      const msg = describe(cause);
      mailStatusText.set(msg);
      toast.error(msg);
    } finally {
      testingMail.set(false);
    }
  };

  const syncMail = async () => {
    syncingMail.set(true);
    mailStatusText.set("");
    try {
      api.saveImapConfig(imap());
      const res = await api.mailSyncApplications(imap(), Number(days()) || 14);
      mailResult.set(res);
      selectedMailIdx.set(res.items.map((_, idx) => idx));
      mailStatusText.set(
        `已扫描最近 ${res.scanned} 封邮件，初筛 ${res.matchedEmails} 封求职邮件，提取出 ${res.items.length} 条可入库进展`,
      );
    } catch (cause) {
      const msg = describe(cause);
      mailStatusText.set(msg);
      toast.error(msg);
    } finally {
      syncingMail.set(false);
    }
  };

  const toggleMailIdx = (idx: number) => {
    selectedMailIdx.update((list) => (list.includes(idx) ? list.filter((i) => i !== idx) : [...list, idx]));
  };

  const commitMails = async () => {
    const res = mailResult();
    if (!res) return;
    const chosen = selectedMailIdx().map((i) => res.items[i]).filter(Boolean);
    if (chosen.length === 0) return;
    committing.set(true);
    try {
      let lastId: string | undefined;
      for (const item of chosen) {
        const saved = await api.intakeCommitSmart({
          entry: item.entry,
          targetApplicationId: item.matchedApplication?.id ?? null,
          resumeId: props.resumes.length === 1 ? props.resumes[0].id : null,
        });
        lastId = saved.id;
      }
      await useJournalStore.getState().hydrate();
      toast.success(`已同步入库 ${chosen.length} 条投递进展`);
      props.onCommitted(lastId);
      props.onClose();
    } catch (cause) {
      toast.error(describe(cause));
    } finally {
      committing.set(false);
    }
  };

  return (
    <Dialog
      open={props.open}
      width={700}
      title="快速同步与智能入库"
      description="支持直接对接 Ocyss/boss-helper 浏览器插件、截图/文本一键解析，以及纯本机只读邮箱同步。"
      closeLabel="关闭"
      onClose={() => !parsing() && !syncingMail() && !committing() && !bhSyncing() && props.onClose()}
      footer={
        <View class="flex-1 flex-row items-center justify-end gap-2">
          <Button variant="ghost" disabled={parsing() || syncingMail() || committing() || bhSyncing()} onPress={props.onClose}>
            关闭
          </Button>
          <If when={mode() === "capture" && parsed()}>
            <Button
              testID="smart-intake-commit"
              variant="primary"
              icon={committing() ? "loaderCircle" : "check"}
              disabled={committing()}
              onPress={() => void commitCapture()}
            >
              {committing() ? "正在入库…" : "确认入库"}
            </Button>
          </If>
          <If when={mode() === "mail" && (mailResult()?.items.length ?? 0) > 0}>
            <Button
              testID="mail-sync-commit"
              variant="primary"
              icon={committing() ? "loaderCircle" : "check"}
              disabled={committing() || selectedMailIdx().length === 0}
              onPress={() => void commitMails()}
            >
              {committing() ? "正在同步…" : `一键入库已选（${selectedMailIdx().length}）`}
            </Button>
          </If>
        </View>
      }
    >
      <View class="gap-4">
        <Segments
          label="入库方式"
          value={mode()}
          options={[
            { value: "boss-helper", label: "Boss直聘助手", icon: "plugZap" },
            { value: "capture", label: "截图 / 文本入库", icon: "camera" },
            { value: "mail", label: "本机邮箱同步", icon: "mail" },
          ]}
          onChange={mode.set}
        />

        {/* 模式 0：Ocyss/boss-helper 自动检测与数据接入 */}
        <If when={mode() === "boss-helper"}>
          <View class="gap-3.5">
            <If when={bhLoading()}>
              <View class="flex-row items-center gap-2 rounded-lg bg-app-surface-muted p-4">
                <Icon name="loaderCircle" size={16} color="app-accent" />
                <Text class="text-xs text-app-text-secondary">正在检测本机浏览器是否已安装 Ocyss/boss-helper 插件…</Text>
              </View>
            </If>

            <If when={!bhLoading() && bhStatus()?.installed}>
              <View class="gap-3 rounded-[10px] border border-app-border bg-app-surface p-4">
                <View class="flex-row items-center justify-between gap-2">
                  <View class="flex-row items-center gap-2">
                    <Icon name="circleCheck" size={18} color="app-accent" />
                    <Text class="text-sm font-semibold text-app-text">已检测到 Boss直聘助手（Ocyss/boss-helper）</Text>
                  </View>
                  <Button size="xs" variant="ghost" icon="refreshCw" disabled={bhLoading() || bhSyncing()} onPress={() => void checkBossHelper()}>
                    重新检测
                  </Button>
                </View>

                <View class="gap-1">
                  <Each of={bhStatus()?.installations ?? []}>
                    {(inst) => (
                      <Text class="text-xs text-app-text-muted">
                        {`${inst().browser}（${inst().profile}）· v${inst().version} · ID: ${inst().extensionId}`}
                      </Text>
                    )}
                  </Each>
                </View>

                <View class="flex-row flex-wrap items-center gap-2 pt-1">
                  <Button
                    testID="boss-helper-sync"
                    variant="primary"
                    size="sm"
                    icon={bhSyncing() ? "loaderCircle" : "refreshCw"}
                    disabled={bhSyncing()}
                    onPress={() => void syncBossHelper()}
                  >
                    {bhSyncing() ? "正在同步…" : "自动同步本地投递数据"}
                  </Button>
                  <Button
                    testID="boss-helper-import"
                    variant="outline"
                    size="sm"
                    icon="upload"
                    disabled={bhSyncing()}
                    onPress={() => void importBossHelperFile()}
                  >
                    导入 Boss-Helper 导出文件 (JSON/CSV)
                  </Button>
                </View>

                <Text class="text-[11px] leading-5 text-app-text-muted">
                  纯本机只读扫描扩展存储并自动按「公司 + 岗位」去重归并，不会修改浏览器数据或触发平台风控。
                </Text>
              </View>
            </If>

            <If when={!bhLoading() && bhStatus() && !bhStatus()!.installed}>
              <View class="gap-3 rounded-[10px] border border-dashed border-app-border bg-app-surface-muted p-4">
                <View class="flex-row items-center gap-2">
                  <Icon name="plugZap" size={18} color="app-accent" />
                  <Text class="text-sm font-semibold text-app-text">尚未检测到 Ocyss/boss-helper 浏览器插件</Text>
                </View>
                <Text class="text-xs leading-5 text-app-text-secondary">
                  Resumer 支持直接对接开源插件 Ocyss/boss-helper。安装后在 Boss直聘网页端投递的记录可自动同步进「求职动态」，无需手动填写。
                </Text>
                <View class="flex-row flex-wrap items-center gap-2">
                  <Button variant="primary" size="sm" icon="externalLink" onPress={() => openBossHelperLink("chrome")}>
                    Chrome 商店安装
                  </Button>
                  <Button variant="outline" size="sm" icon="externalLink" onPress={() => openBossHelperLink("releases")}>
                    GitHub Release 下载（国内推荐）
                  </Button>
                  <Button variant="ghost" size="sm" icon="github" onPress={() => openBossHelperLink("github")}>
                    查看开源项目
                  </Button>
                </View>
                <View class="flex-row flex-wrap items-center justify-between gap-2 border-t border-app-border pt-3">
                  <Text class="text-[11px] text-app-text-muted">如已在其他浏览器安装或导出了数据，也可以直接导入文件</Text>
                  <View class="flex-row items-center gap-2">
                    <Button size="xs" variant="outline" icon="upload" disabled={bhSyncing()} onPress={() => void importBossHelperFile()}>
                      导入 JSON/CSV
                    </Button>
                    <Button size="xs" variant="outline" icon="refreshCw" disabled={bhLoading()} onPress={() => void checkBossHelper()}>
                      安装好了，重新检测
                    </Button>
                  </View>
                </View>
              </View>
            </If>

            <If when={bhSummary()}>
              <Text class="text-xs leading-5 text-app-text-secondary">{bhSummary()}</Text>
            </If>
          </View>
        </If>

        {/* 模式 1：截图 / 文本 */}
        <If when={mode() === "capture"}>
          <Scroll scrollbar={PAGE_SCROLLBAR} class="max-h-[480px]">
            <View class="gap-3.5 pr-1">
              <View class="flex-row flex-wrap items-center gap-2">
                <Button testID="smart-intake-pick-image" variant="outline" size="sm" icon="camera" disabled={parsing()} onPress={() => void pickImage()}>
                  {imageName() ? `更换截图（${imageName()}）` : "选择截图（Boss/脉脉/微信/邮件）"}
                </Button>
                <If when={imageName()}>
                  <Button
                    variant="ghost"
                    size="xs"
                    icon="x"
                    onPress={() => {
                      imageName.set("");
                      imageBase64.set("");
                    }}
                  >
                    清除图片
                  </Button>
                </If>
              </View>

              <Textarea
                testID="smart-intake-text"
                label="粘贴招聘信息、HR 微信聊天或面试通知"
                class="min-h-24"
                placeholder="例如：直接粘贴 Boss直聘/实习僧/猎聘的岗位文字、HR 约面微信（含时间与腾讯会议号）或 Offer 邮件正文…"
                value={rawText()}
                onChange={rawText.set}
              />

              <View class="flex-row items-center justify-between gap-2">
                <Text class="text-[11px] text-app-text-muted">可单独传截图、单独贴文字，或图文一起解析</Text>
                <Button
                  testID="smart-intake-parse"
                  variant="primary"
                  size="sm"
                  icon={parsing() ? "loaderCircle" : "sparkles"}
                  disabled={parsing() || (!rawText().trim() && !imageBase64())}
                  onPress={() => void runParse()}
                >
                  {parsing() ? "正在解析…" : "AI 识别并匹配"}
                </Button>
              </View>

              <If when={parsed()}>
                {(res) => (
                  <View class="gap-3 rounded-[10px] border border-app-border bg-app-surface-muted p-4">
                    <View class="flex-row flex-wrap items-center justify-between gap-2">
                      <Text class="text-sm font-semibold text-app-text">
                        {[res().extracted.company || "未识别公司", res().extracted.role].filter(Boolean).join(" · ")}
                      </Text>
                      <View class="rounded bg-app-accent-soft px-2 py-0.5">
                        <Text class="text-[11px] font-medium text-app-accent">
                          {STATUS_LABELS[res().extracted.status || "submitted"] || res().extracted.status || "已投递"}
                        </Text>
                      </View>
                    </View>

                    <Text class="text-xs text-app-text-muted">
                      {[
                        res().extracted.channel ? `渠道：${res().extracted.channel}` : null,
                        res().extracted.appliedDate ? `日期：${res().extracted.appliedDate}` : null,
                        res().extracted.hrName ? `联系人：${res().extracted.hrName}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "渠道与日期将在入库时自动补全"}
                    </Text>

                    <If when={res().extracted.interview}>
                      {(iv) => (
                        <View class="rounded-lg border border-app-border bg-app-surface p-2.5">
                          <Text class="text-xs font-medium text-app-text">
                            {`识别到面试安排：${iv().round || "面试"}${iv().scheduledAt ? ` · ${iv().scheduledAt}` : ""}`}
                          </Text>
                          <If when={iv().location}>
                            <Text class="mt-0.5 text-[11px] text-app-text-muted">{`地点 / 会议：${iv().location}`}</Text>
                          </If>
                        </View>
                      )}
                    </If>

                    <If when={res().extracted.notes}>
                      <Text class="text-xs leading-relaxed text-app-text-secondary">{res().extracted.notes}</Text>
                    </If>

                    <If when={res().matchedApplication}>
                      {(matched) => (
                        <View class="flex-row flex-wrap items-center justify-between gap-2 rounded-lg border border-app-accent/40 bg-app-accent-soft/40 px-3 py-2">
                          <Text class="min-w-0 flex-1 text-xs text-app-text">
                            {`已匹配到现有投递「${matched().company} · ${matched().role || "—"}」，将直接更新状态并追加记录`}
                          </Text>
                          <Button size="xs" variant="ghost" onPress={() => mergeTarget.update((v) => !v)}>
                            {mergeTarget() ? "改为新建一条" : "恢复自动归并"}
                          </Button>
                        </View>
                      )}
                    </If>

                    <If when={(!res().matchedApplication || !mergeTarget()) && props.resumes.length > 0}>
                      <View class="flex-row items-center gap-2">
                        <Text class="text-xs text-app-text-muted">关联简历</Text>
                        <Select
                          size="sm"
                          label="关联简历"
                          value={selectedResumeId()}
                          options={[{ value: "", label: "暂不关联" }, ...props.resumes.map((r) => ({ value: r.id, label: r.title }))]}
                          onChange={selectedResumeId.set}
                        />
                      </View>
                    </If>
                  </View>
                )}
              </If>
            </View>
          </Scroll>
        </If>

        {/* 模式 2：本机 IMAP 只读邮箱同步 */}
        <If when={mode() === "mail"}>
          <Scroll scrollbar={PAGE_SCROLLBAR} class="max-h-[480px]">
            <View class="gap-3.5 pr-1">
              <View class="rounded-lg bg-app-surface-muted p-3">
                <Text class="text-xs leading-5 text-app-text-secondary">
                  纯本机 TLS 只读连接（IMAP EXAMINE 模式），不修改邮件已读状态、不删邮件，账号与授权码仅存于本机。本地先按求职关键词初筛，仅将招聘相关邮件送入模型提取进展。
                </Text>
              </View>

              <View class="flex-row flex-wrap items-center gap-1.5">
                <Text class="text-[11px] text-app-text-muted">常用预设：</Text>
                <Each of={IMAP_PRESETS} key={(p) => p.host}>
                  {(preset) => (
                    <BaseButton
                      onPress={() => updateImap({ host: preset().host, port: preset().port })}
                      class={`rounded-md border px-2 py-1 ${
                        imap().host === preset().host
                          ? "border-app-accent bg-app-accent-soft"
                          : "border-app-border bg-app-surface hover:bg-app-hover"
                      }`}
                    >
                      <Text class={`text-[11px] ${imap().host === preset().host ? "font-medium text-app-accent" : "text-app-text"}`}>
                        {preset().label}
                      </Text>
                    </BaseButton>
                  )}
                </Each>
              </View>

              <View class="grid grid-cols-2 gap-2.5">
                <View class="gap-1">
                  <Text class="text-xs text-app-text">IMAP 服务器</Text>
                  <Input label="IMAP 服务器" value={imap().host} placeholder="imap.qq.com" onChange={(host) => updateImap({ host })} />
                </View>
                <View class="gap-1">
                  <Text class="text-xs text-app-text">同步范围（最近天数）</Text>
                  <Input label="同步天数" value={days()} placeholder="14" onChange={days.set} />
                </View>
                <View class="gap-1">
                  <Text class="text-xs text-app-text">邮箱账号</Text>
                  <Input label="邮箱账号" value={imap().username} placeholder="name@qq.com" onChange={(username) => updateImap({ username })} />
                </View>
                <View class="gap-1">
                  <Text class="text-xs text-app-text">IMAP 授权码 / 应用专用密码</Text>
                  <Input
                    label="IMAP 授权码"
                    secret
                    value={imap().password}
                    placeholder="在邮箱设置里开启 IMAP 后获取"
                    onChange={(password) => updateImap({ password })}
                  />
                </View>
              </View>

              <View class="flex-row flex-wrap items-center justify-between gap-2">
                <Button variant="outline" size="sm" icon={testingMail() ? "loaderCircle" : "plugZap"} disabled={testingMail() || syncingMail()} onPress={() => void testImap()}>
                  {testingMail() ? "正在测试…" : "测试连接"}
                </Button>
                <Button testID="mail-sync-run" variant="primary" size="sm" icon={syncingMail() ? "loaderCircle" : "refreshCw"} disabled={syncingMail() || testingMail()} onPress={() => void syncMail()}>
                  {syncingMail() ? "正在拉取并识别…" : "拉取招聘邮件"}
                </Button>
              </View>

              <If when={mailStatusText()}>
                <Text class="text-xs text-app-text-secondary">{mailStatusText()}</Text>
              </If>

              <If when={(mailResult()?.items.length ?? 0) > 0}>
                <View class="gap-2">
                  <Each of={mailResult()?.items ?? []}>
                    {(item, idx) => {
                      const checked = () => selectedMailIdx().includes(idx());
                      return (
                        <BaseButton
                          selected={checked()}
                          onPress={() => toggleMailIdx(idx())}
                          class="items-stretch rounded-lg border border-app-border bg-app-surface p-3 hover:bg-app-hover selected:border-app-accent selected:bg-app-accent-soft/40"
                        >
                          <View class="flex-row items-center justify-between gap-2">
                            <View class="min-w-0 flex-1 flex-row items-center gap-2">
                              <Icon name={checked() ? "circleCheck" : "circle"} size={15} color={checked() ? "app-accent" : "app-text-muted"} />
                              <Text class="truncate text-xs font-semibold text-app-text">
                                {[item().entry.company, item().entry.role].filter(Boolean).join(" · ")}
                              </Text>
                            </View>
                            <Text class="shrink-0 text-[10px] text-app-accent">
                              {item().matchedApplication ? "更新已有投递" : "新建投递"}
                            </Text>
                          </View>
                          <Text class="mt-1 truncate text-[11px] text-app-text-muted">
                            {`${STATUS_LABELS[item().entry.status || "submitted"] || item().entry.status}${item().entry.interview?.scheduledAt ? ` · 面试 ${item().entry.interview!.scheduledAt}` : ""}${item().entry.mailSubject ? ` · ${item().entry.mailSubject}` : ""}`}
                          </Text>
                          <If when={item().entry.notes}>
                            <Text class="mt-1 line-clamp-2 text-[11px] text-app-text-secondary">{item().entry.notes}</Text>
                          </If>
                        </BaseButton>
                      );
                    }}
                  </Each>
                </View>
              </If>
            </View>
          </Scroll>
        </If>
      </View>
    </Dialog>
  );
}
