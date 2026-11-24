import { mount, signal, Text, View } from "nsh";
import { Button as BaseButton } from "nsh/base";
import { navigate } from "../lib/router";
import { PageBoundary } from "./PageBoundary";

// PageBoundary.test.tsx 的入口：一个按一下就在渲染时出错的页面，旁边是不该受影响的导航。
const broken = signal(false);
let failures = 0;

function Page() {
  return (
    <View>
      <Text>页面正常</Text>
      <BaseButton onPress={() => broken.set(true)}>
        <Text>弄坏页面</Text>
      </BaseButton>
      <If when={broken()}>
        {() => {
          // 头两次渲染出错，之后恢复：分别用来验证“重试”与“换页后重置”。
          if (failures++ < 2) throw new Error("渲染失败示例");
          return <Text>已恢复</Text>;
        }}
      </If>
    </View>
  );
}

mount(() => (
  <View class="flex-1">
    <BaseButton onPress={() => navigate({ name: "insights" })}>
      <Text>导航仍在</Text>
    </BaseButton>
    <PageBoundary>
      <Page />
    </PageBoundary>
  </View>
));
