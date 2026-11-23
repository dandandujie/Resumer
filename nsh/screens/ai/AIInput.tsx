import { signal, Text, View } from "nsh";
import { Input as BaseInput } from "nsh/base";
import { t } from "nsh/i18n";
import { zh } from "../../lib/locale";
import type { AIChannel } from "../../stores/settings-store";
import { Button } from "../../ui/Button";
import { Popover } from "../../ui/Controls";
import { Select } from "../../ui/Field";

const ta = (key: string) => t(`ai.${key}`);
const configured = (channel: AIChannel) => !!channel.apiKey.trim() && !!channel.baseURL.trim();

/** 对话输入区：回车发送，Shift+回车换行；左下角切换渠道与模型。 */
export function AIInput(props: {
  input: string;
  loading: boolean;
  models: string[];
  channels: AIChannel[];
  activeChannelId?: string | null;
  /** 当前渠道已配置但没有常用模型：提示去设置。 */
  needsModelSetup?: boolean;
  effectiveModel?: string;
  placeholder?: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onSelectChannel: (id: string) => void;
  onModelChange: (model: string) => void;
  onOpenSettings: () => void;
  onStop: () => void;
}) {
  const optionsOpen = signal(false);
  const activeChannel = () => props.channels.find((c) => c.id === props.activeChannelId);
  const modelOptions = () => [...new Set([...props.models, ...(props.effectiveModel ? [props.effectiveModel] : [])])].map((id) => ({ value: id, label: id }));
  return (
    <View class="shrink-0 p-3">
      <View class="rounded-2xl border border-app-border bg-app-surface-muted focus-within:border-app-text/30 focus-within:bg-app-surface">
        <BaseInput
          testID="ai-input"
          multiline
          submitBehavior="submit"
          accessibilityLabel={zh() ? "和 AI 讨论简历" : "Discuss your resume"}
          value={props.input}
          placeholder={props.placeholder ?? ta("placeholder")}
          onChange={({ value }) => props.onChange(value)}
          onSubmit={props.onSubmit}
          class="mb-[5px] min-h-[60px] max-h-40 px-4 pt-3 pb-2 text-sm text-app-text placeholder:text-app-text-muted"
        />
        <View class="flex-row items-center justify-between gap-2 px-3 pb-2.5">
          <View class="min-w-0 flex-1 items-start">
            <If
              when={props.channels.some(configured)}
              else={
                <Button size="xs" variant="ghost" icon="settings2" onPress={props.onOpenSettings}>
                  {zh() ? "设置 AI" : "Set up AI"}
                </Button>
              }
            >
              <Popover
                open={optionsOpen()}
                onOpenChange={optionsOpen.set}
                class="w-72 gap-3 p-4"
                trigger={
                  <Button size="xs" variant="ghost" trailingIcon="chevronDown" disabled={props.loading} class="max-w-full shrink" label={zh() ? "模型与渠道" : "Model and channel"}>
                    {`${zh() ? "AI 设置" : "AI settings"}  ${props.needsModelSetup ? ta("needModelSetup") : props.effectiveModel || ta("model")}`}
                  </Button>
                }
              >
                <View class="gap-1.5">
                  <Text class="text-xs text-app-text-muted">{zh() ? "AI 渠道" : "AI channel"}</Text>
                  <Select
                    label={zh() ? "AI 渠道" : "AI channel"}
                    value={activeChannel() && configured(activeChannel()!) ? activeChannel()!.id : ""}
                    options={props.channels.filter(configured).map((c) => ({ value: c.id, label: c.name }))}
                    onChange={props.onSelectChannel}
                  />
                </View>
                <If when={!props.needsModelSetup}>
                  <View class="gap-1.5">
                    <Text class="text-xs text-app-text-muted">{ta("model")}</Text>
                    <Select
                      label={ta("model")}
                      value={props.effectiveModel ?? ""}
                      options={modelOptions()}
                      onChange={(model) => {
                        props.onModelChange(model);
                        optionsOpen.set(false);
                      }}
                    />
                  </View>
                </If>
                <Button
                  size="xs"
                  variant="ghost"
                  icon="settings2"
                  class="self-start"
                  onPress={() => {
                    optionsOpen.set(false);
                    props.onOpenSettings();
                  }}
                >
                  {props.needsModelSetup ? ta("needModelSetup") : ta("channelSettingsEntry")}
                </Button>
              </Popover>
            </If>
          </View>
          <If
            when={props.loading}
            else={<Button testID="ai-send" size="icon-sm" variant="primary" icon="sendHorizontal" label={zh() ? "发送（Enter）；Shift + Enter 换行" : "Send (Enter); Shift + Enter for a new line"} disabled={!props.input.trim()} onPress={props.onSubmit} />}
          >
            <Button size="icon-sm" variant="outline" icon="square" label={ta("stopGenerate")} onPress={props.onStop} />
          </If>
        </View>
      </View>
    </View>
  );
}
