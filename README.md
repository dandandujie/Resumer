# Resumer

本地优先的求职工作台：**写好简历 → 投出去 → 记住每一步进展 → 面试前有准备**。基于 **[nsh](https://github.com/longbridge/nsh)（原生界面）+ Rust 核心** 构建，所有数据存在本机 SQLite，不需要登录、不需要服务器。

原项目链接：<https://github.com/twwch/JadeAI>

当前版本 **0.7.1**：正式固定统一界面设计，完善手动保存与关键节点版本历史，加入跨模块自然语言助手、混合资料与录音提炼、多标签筛选及持续维护的求职 Wiki。完整变更见 [CHANGELOG.md](CHANGELOG.md)。

## 三个模块

### 工作台 —— 把时间花在内容上，而不是排版上
- 多份简历并存，卡片直接展示姓名/岗位/最近经历/技能，以及这份简历已投了几家
- 拖拽排序 + 实时 A4 预览；`classic` / `modern` 两套模板，主题（颜色、字体、间距、页边距）随时调
- 导出 PDF（含智能一页）、DOCX（带样式表，WPS/Word 可继续编辑）、HTML、Markdown、TXT、JSON；JSON 可再导入
- 导入 DOCX、PDF、图片后由 AI 分析，转换为 Resumer 的结构化简历，再使用 App 的编辑与排版能力；替换前保留历史快照
- 也可用一段描述让 AI 生成结构化初稿
- 排版页签：内置“标准”预设，可将自己的颜色、字体和间距保存为自定义预设；支持中文字体 × 西文字体、字号、行距、页边距、标题样式、日期格式
- 选中一段文字即可通过格式栏单独改粗斜下划线、颜色、字号、字体，预览 / PDF / DOCX 保留局部格式
- 模块管理直接展示排序与增减入口；条目卡片可折叠、拖拽与上下移，正在编辑的条目在预览里高亮并双向定位
- 工作经历可编辑公司旁的工作地点，预览和导出中与公司名同行；个人信息保留照片与文字组成的居中布局
- 每条经历旁的 ✨：量化改写 / STAR 化 / 换用 JD 原词，结果以提案卡出现，采纳才生效
- 保存、导入、导出、版本历史常显；草稿保存与版本留档分开。自动保存开关位于保存按钮左侧，默认关闭；未保存离开或退出时可选择保存、不保存、取消。普通保存只更新工作稿，关键节点（手动命名、导出/投递、导入或恢复前保护）才留快照，相同内容复用并保留事件；没有定时快照。历史可筛选、命名、预览与对比，关联投递的版本受删除保护

**简历 AI 助手**（编辑器右侧）内置中国就业市场的猎头与 HR 视角：HR 初筛的视线路径、ATS 关键词命中逻辑、六类行业岗位的侧重、量化写作法则与"绝不编造数字"的红线。它会生成改稿提案（在隔离工作稿中生成，采纳后才更新编辑器，再由你决定是否保存），也看得到这份简历投过哪些岗位、目标 JD 是什么。

配套工具：JD 匹配分析（硬性门槛 / 命中与缺失的 JD 原词 / ATS 评分 → 一键优化或派生一份定制副本）、语法检查（中文简历专项病灶）、中英互译、求职文案（Boss 开场白 / 邮件求职信 / 一分钟自我介绍）。

### 求职动态 —— 投了哪里、进展如何、接下来要做什么
- 一条**投递记录** = 一家公司 + 一个岗位 + 当时用的那份简历。同一份简历可以投多个岗位，同一个岗位不同时期也可以用不同简历投
- 快速记录：先粘贴招聘信息，AI 提取公司与岗位后预览确认；联系人、渠道与排期等按需展开。只有一份简历时自动关联，多份时明确选择
- **对接 Ocyss/boss-helper 插件**：自动检测本机 Chrome / Edge / Arc / Brave 是否已安装开源插件 [Ocyss/boss-helper](https://github.com/Ocyss/boss-helper)；已安装可一键只读同步本地扩展存储或导入导出的 JSON/CSV 投递数据并自动去重归并，未安装提供 Chrome 商店与 GitHub Release 安装引导
- **零表单智能入库**：支持直接选择截图（Boss直聘 / 实习僧 / 智联 / 脉脉 / 猎聘 / HR 微信 / 邮件通知）或粘贴文本，一步提取公司、岗位、渠道、状态、面试时间与地点，并自动匹配归并到已有投递；导出 PDF/DOCX 时默认直接关闭，也提供可选开关按需顺手记为今日投递并绑定导出版本
- **本机 IMAP 只读邮箱同步**：纯本机 TLS 直连求职邮箱（QQ / 163 / 126 / Gmail / Outlook，只读 `EXAMINE` 模式不改已读、不删邮件），本地关键词初筛招聘邮件后自动抽取面试邀约、笔试与 Offer/拒信进展，勾选后一键归并入库
- 每条记录自带：渠道、投递日期、HR 及联系方式、**完整 JD**、备注、**多轮面试**（轮次 / 形式 / 时间 / 地点或会议链接 / 面试官 / 考察重点 / 笔记）、最终结果与复盘、下次跟进日期
- 页面顶部是**接下来 7 天**：排好的面试、逾期与今日到期的跟进；旁边是投递→初筛→面试→Offer 的转化漏斗
- 从任意一条投递可以直接发起 **JD 匹配分析 / 求职文案 / 模拟面试**，JD、公司、岗位、轮次自动带入，不用再复制粘贴
- 自然语言助手覆盖求职总览及投递的概要、面试、结果：描述一次投递、改期或复盘，先核对具体变更再应用；未提及字段保留，过期提案拒绝覆盖新编辑。
- **模拟面试**支持用自然语言设置公司、岗位、轮次和练习重点，也可直接围绕简历开始，也可按需带入目标公司与 JD；说"结束"得到结构化评价，一键存档到对应投递
- **面试录音**：在投递的面试记录中多选导入 MP3 / M4A / WAV / MP4 / WEBM / OGG / FLAC 原件（单个最大 250 MB），设置独立语音服务后转写；可校对、保存并生成可修改的提炼提案；采纳后仅提炼知识进入常用检索，原件与完整转写留存
- 语音服务支持 OpenAI `/audio/transcriptions` 兼容协议和本地 Whisper 服务，点击转写才发送音频；超过 24 MB 时使用已安装的 FFmpeg 按 15 分钟分段，失败重试复用已完成分段。外部服务与 FFmpeg 由用户自行配置
- 简历删除后，投递记录仍保留（只是不再关联简历）
- 结果落定后可「复盘并沉淀」：生成经验页与 SOP 修订提案；面试前可一键生成「面试准备包」

### 知识库 —— SAG-Wiki 零预编译原文检索与引用溯源

- 架构全面转向 [Zleap-AI/SAG-Wiki](https://github.com/Zleap-AI/SAG-Wiki) 理念，在 `crates/resumer-core` 内原生实现 **SAG-Wiki 引擎**，彻底移除需要反复消耗 Token 的预编译 Wiki 与维护提案流程
- **直接挂载本地文件夹**：支持将任意本地 Markdown / Obsidian / PDF / DOCX / TXT / CSV / XLSX 目录加入索引，原文件保持原地不动（移除目录不会删除本机文件）；内置 `knowledge/` 目录自动挂载
- **零 LLM、零向量极速索引**：增量扫描文件修改时间与大小，SQLite 记录原文的 Markdown 标题路径（`heading_path`）、精确行号范围（`L起–L止`）与字符偏移，并建立中英双语 2-gram FTS5 索引
- **极速检索与 `@` 引用问答**：无需 API Key 即可毫秒级检索原文证据；配置 AI 渠道后支持跨文件二跳证据拼装的引用问答，可点 `@` 限定特定文档，每条引用点击直达原文高亮行并可一键用系统默认应用打开原件
- **全链路 AI 检索统一**：简历 AI 助手（`listKnowledgeCollections` / `searchKnowledge` / `readKnowledge`）、JD 匹配与求职信预检索、跨模块工作区助手统一接入 SAG-Wiki 原文证据检索与行号溯源
- **资料与技能**：继续保留按主题组织的原始资料集、录音转写提炼与独立启停的 Skill 技能包（`SKILL.md` / ZIP），上传脚本不执行；面试练习沉淀的待补清单保留在 **待复习** 页签

## 自定义模板与经历练习

- 编辑器 → **排版** → **设计我的模板**：选择单双栏，使用密度、字体搭配和区域按钮调整；在纸张预览点姓名、标题或正文可定位设置。窄窗口切到“预览”查看，点选后自动返回设置。
- 调整后点击 **保存为我的模板**。保存版式、颜色/字体/间距与模块顺序，不保存个人资料和经历内容；可在其它简历套用，也可在新建窗口选择模板创建空白简历。精细字号、页边距与字体控制仍在“精细调整”中。
- 经历描述或成果旁点击 **这段 → 练习怎么讲这段经历**，也可从工具栏或投递记录发起模拟面试。开始时保存当前简历并冻结依据版本，回答、请求解释和跳题分别记录；每轮完整存档，关闭后可继续。未提交文字仅在当前应用会话内保留，关闭应用前需提交。
- **结束并复盘** 后可查看有回答依据的知识/表达/事实缺口、审阅改写、生成Wiki提案。复盘失败不丢失问答，可重试。知识库 → **待复习** 汇总所有练习中的待补内容；笔记、状态与来源保存在本机数据库。
- 模板主题由预览和导出共用，DOCX使用可编辑表格与样式。程序及OOXML测试不能替代在用户目标Word/WPS版本中的完整跨软件版式验收；真实模型的提问和判断仍需核对。

## 从已有素材开始

- 工作台以导入和自然描述为起点，不要求先完成 AI 配置和求职目标清单
- AI 生成简历只需一段经历或散乱笔记；补充要求按需展开，未知事实留白
- 分析与求职文案可选择已有投递，一次带入公司、岗位与 JD；从功能进入设置后返回原任务并保留输入
- 已确认的界面风格参考 [Claude Stats](https://github.com/1pitaph/claude-stats)：冷灰工作区、暖米白面板、橙色强调，中文系统字体与英文 Sora；支持浅色、深色和跟随系统。简历纸张的字体与颜色独立控制，正式规范见 [DESIGN.md](DESIGN.md)，后续开发遵循 [AGENTS.md](AGENTS.md)，运行 `pnpm check:design` 检查设计基线

## 桌面随记提醒

工作随记页 → **桌面提醒**，开启后选择时间和星期；可先“试一下”。App在后台时会出现独立输入小窗，写几句后点**记下，收起**，不用打开主界面。X / Esc保留草稿，也可选15分钟后或今天跳过。支持文字、粘贴和系统听写，不新增录音采集。

开启后关闭主窗口会继续在菜单栏/托盘运行；菜单中可打开、随手记或退出。**退出应用后不提醒**，未设置开机自启；电脑休眠错过超过15分钟的提醒会跳过，不补发。原话先保存在SQLite，AI不可用不影响记录；随记页可查看来源、重试整理和审阅简历素材。

## 技术栈

| 层级 | 技术 |
| --- | --- |
| 界面 | [nsh](https://github.com/longbridge/nsh) 原生控件，TSX 编写（`nsh/`），不经浏览器内核渲染 |
| 核心 | Rust crate `crates/resumer-core`：全部业务命令，与界面宿主无关 |
| 简历纸张 | HTML 模板（`nsh/lib/paper`）在 WebView 中预览，与导出共用同一份排版 |
| 原文档编辑 | `@docx-editor.dev/core/react` 2.24.0（Apache-2.0），预先构建为单页装入 WebView |
| 数据库 | SQLite（rusqlite 内嵌，23 个迁移；SAG-Wiki 中英双语 FTS5 索引） |
| AI 调用 | Rust `reqwest` 流式代理 OpenAI 兼容 / Anthropic / Gemini 三种协议 |
| 导出 | 系统 Chromium 系浏览器渲染 PDF；`docx-rs`；自渲染 HTML / Markdown |

## 快速开始

运行与打包只需要 Rust stable（1.97+）和 nsh 命令行工具。应用使用 `nsh` 正式版 `v0.7.2`（与 `nsh/Cargo.toml` 里的 `tag` 一致），可从官网安装脚本或源码安装：

```bash
cargo install --git https://github.com/longbridge/nsh --tag v0.7.2 --locked nsh-cli
```

Node.js 22.13+ 与 pnpm 11.7.0 只用于脚本测试、设计守卫和几个生成工具（图标、文案、纸面样式、原文档编辑页）；生成结果已随仓库提交，改动对应来源后才需要重新生成。`packageManager` 固定 pnpm 版本，DOCX 引擎补丁在安装依赖时自动应用。

```bash
corepack enable
pnpm install
pnpm dev        # nsh run nsh：开发窗口，改动界面即时生效
```

常用命令：`pnpm check`（界面类型检查）、`pnpm test:app`（界面无头用例）、`pnpm package:mac` / `pnpm package:win`（打包到 `nsh/.nsh/out`）、`pnpm lint`、`pnpm type-check`（原文档编辑页）、`pnpm test`（脚本断言，含设计守卫与模块边界）；核心 `cargo test --manifest-path crates/resumer-core/Cargo.toml`。界面用例会写数据目录，运行时用 `RESUMER_DATA_DIR` 指到临时目录。提交前完整验收与 CI 相同，见 [ci.yml](.github/workflows/ci.yml)。

`pnpm run clean --dry-run` 预览可清理目录，`pnpm clean` 删除 Rust 编译缓存、本地打包输出、旧版 Web 构建产物及临时测试文件。运行前停止开发、测试与打包进程；清理后首次编译会重新生成缓存。依赖、内置字体、设计基线、验收截图和应用数据均保留。

首次使用：设置 → AI 渠道，选一个渠道（OpenAI / **OpenAI Codex (Responses)** / Anthropic / Gemini / DeepSeek / Moonshot / **OpenCode Go** / **OpenCode Zen** / **OpenRouter** / **智谱 Coding Plan** / **MiniMax Coding Plan** / 硅基流动，或任意 OpenAI 格式中转）填入 API Key，「测试连接」后挑几个常用模型即可。支持 **OpenCode Go**（5h / 周 / 月窗口）、DeepSeek、OpenRouter、Moonshot (Kimi) 与硅基流动的订阅额度 / 余额简要同步显示；Codex 系列模型原生走 OpenAI Responses 协议（如需直接使用 ChatGPT Plus/Pro 网页订阅，可配合本机 OAuth 网关如 `codex-as-api` 将 Base URL 指向本机地址）。

设置 → 通用设置集中管理语言、自动保存、联网搜索和备份。所有搜索配置均直接显示，单选决定当前使用的服务：

- 无独立 Key：模型自带、DuckDuckGo、Bing、Google、百度；公开网页搜索可能受限流影响，模型自带方式取决于渠道能力。
- 独立服务：Tavily、Grok / xAI、豆包 / 火山方舟、DeepSeek 原生搜索、DeepSeek 直接检索；均提供独立测试按钮。
- 豆包需要支持搜索的模型或推理接入点。DeepSeek 两种方式参照[官方 Harness](https://github.com/deepseek-ai/deepseek-harness)的 Messages 与 Search API 实现，实际可用性取决于账号权限。搜索配置与主聊天模型配置分开保存。

界面用例（`nsh/App.test.tsx` 等）与真窗口走查（`nsh/.acceptance`，需图形环境，不在 CI 内）都使用隔离的虚构数据，不连接个人资料库。本地 HTTP 协议测试覆盖搜索请求与结果解析，不代表已使用真实付费账号联调全部服务。

## 数据与隐私

所有数据均在本机：

- `app_data_dir/reseumer.db` —— 简历与版本历史、投递记录、模拟面试存档、AI 对话（macOS: `~/Library/Application Support/com.reseumer.desktop.nsh/`）
- `app_data_dir/knowledge/` —— 知识库：Wiki（Markdown，可用 Obsidian 打开）、`materials/` 普通原件、`skills/` 技能包；完整解析文本和索引存在数据库中
- `app_data_dir/ui-settings.json` —— 界面设置与 AI / 搜索配置（含 API Key）；请求由桌面端直接发给你配置的模型服务商，不经过任何中间服务器

0.7.1 及更早的版本（Tauri）使用 `com.reseumer.desktop/`。当前版本首次启动时若检测到旧目录存在数据库且新目录为空，会自动将数据库与知识库无损复制到 `com.reseumer.desktop.nsh/`（不修改或删除旧目录）；原 WebView 里的 API Key 等前端设置仍可通过旧版「导出备份」再「从备份恢复」或手动重填。

换设备或清理应用数据前，用「设置 → 通用设置 → 数据与备份 → 导出备份」得到一个 zip（含数据库、知识库与 AI / 搜索配置），在新设备「从备份恢复」即可。备份包含 API Key，请妥善保管。

## 说明与限制

- 新文件统一经 AI 转成结构化简历；原文档模式仅用于已有数据的兼容。导出的目标是保留 App 简历的内容、样式与布局，跨 Word/WPS 的完整简历保真验收仍在进行。PDF 保留文字与图片，但 Office 将 PDF 转为可编辑文档时可能重新排版。
- DOCX 自动嵌入所使用的内置开源中文字体，便于接收方继续编辑；完整字库会增大文件。系统字体仅写入名称，接收设备需安装相应字体。
- DOCX 引擎的开源许可、字体声明及字距补丁说明见 [licenses](nsh/assets/licenses/README.md)。底层样本测试不能替代从 App 编辑、导出到 Word/WPS 修改保存的完整使用流程验收。

- PDF 导出调用本机已安装的 Chromium 系浏览器（Chrome / Edge / Brave / Vivaldi / Opera / Arc 均可）；未安装时可先导出 HTML 再用浏览器打印
- GitHub Actions 只构建 Apple Silicon 的 macOS 包与 x64 的 Windows 包；Intel Mac / Linux 需本地构建

## macOS 首次启动

安装包仅 ad-hoc 签名，首次打开可能被 Gatekeeper 拦截：

**方式 A（推荐）**：`brew tap dandandujie/reseumer && brew install --cask reseumer`

**方式 B**：安装后执行 `xattr -cr /Applications/Resumer.app`，或 Finder 右键 → 打开。

## 许可证

Apache-2.0，见 [LICENSE](./LICENSE)。致谢：对话交互参考 [Cherry Studio](https://github.com/CherryHQ/cherry-studio)。

## 友情链接

- [linux.do](https://linux.do)

### 工作随记

在工作区或编辑器点击“随手记”，也可在应用内按 `⌘/Ctrl + Shift + J`。随口留下一段原话，不必按日打卡或填写 STAR；日期和所属经历按需补充。原话先存本机，有 AI 配置时可开启后台整理，失败可重试。

“工作随记”支持关键词/经历筛选、回忆式提问和有来源的素材整理；在简历工作经历中点击“从随记补充”，核对来源与归属后追加到草稿，可撤销。产品原则见 [PRODUCT.md](PRODUCT.md)。
