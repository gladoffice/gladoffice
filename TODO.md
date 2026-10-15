<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice TODO

更新：2026-10-14。工作落在 `next`，`main` 每次随之快进。规则见 [`AGENTS.md`](AGENTS.md)，现状和背景见 [`docs/HANDOVER.md`](docs/HANDOVER.md)，规格见 [`docs/spec/`](docs/spec/README.md)。

本文件只记**还要做的事**和**要你决定或你自己做的事**。做完的事看 `git log`；2026-10-11 之前的完整台账（各阶段明细、Codex/Dot 的验证记录、云端整合日志）在标签 `archive/ledger-20261011` 里：`git show archive/ledger-20261011:TODO.md`。

**禁止 push，禁止部署。**

## 正在做

- [x] 审查第一轮（2026-10-11）：整理台账；死代码扫描（删约 6,600 行，含 `project-store` 包和 176 条无用文字键）；9 个并行审查（安全、丢数据、Docs、PDF、AI/Sheets/外壳、PowerPoint，以及同一标准审 Claude 自己的 Slides、文件格式、外壳等代码）；7 个修复分支合并。修掉的要点：保存后旧恢复副本覆盖新文件、Slides/Code 保存期间的编辑被标成已保存、`.gladoffice` 连接线和 Docs 粘贴（公式、受保护块）注入、桌面版读写任意路径、AI 错误一律显示同一句、带图片对话每个字深拷贝、PDF 签名文件改提示破坏签名、PowerPoint 编辑后保存需修复（语料 26 份→0）、导出 PDF 遇折行/从右往左文字崩溃、转换器排队卡死、CLI 写坏非 UTF-8 文件等约 70 项；新文字由 Sonnet 子代理译成 20 种语言。验证：类型检查、lint、全部单元测试、构建（首屏 65.2 KiB Brotli）、Chromium E2E 568 通过（失败项均已查明并重跑通过）。
- [x] 审查第二步（2026-10-11，大部分）：AI 通信改为一问一答，一次 AI 操作一步撤销（只有仍是最近修改时才能“撤销 AI”，否则先撤销之后的编辑），AI 输出在后台新标签里打开、各自撤销；删除 `ai-provider` 包、旧 AI 桥接、Sheets 跨标签撤销流程、Docs 的 Electron 宿主层和 React 残留、`packages/ui` 无人用的 React 组件、为未发布版本写的迁移、Sheets `desktop-api.ts` 的 Electron 定义；`EditorContext.exportFile` 改为必填；主题颜色检查覆盖全部样式和 Svelte 文件。合计约删 4.5 万行（源码约 2.2 万、测试约 2.3 万），首屏 JS 65 → 56.5 KiB。验证：类型检查、lint、全部单元测试、构建、Chromium E2E 全量（失败项均已修复后重跑通过）。Dot 重复的 74 种表格样式目录保留：引擎的样式模型缺少导入导出需要的 XML、四角区域和各边框。Docs 的 Zotero 引用保留，桌面版恢复时再看。
- [x] 审查第二步余项（2026-10-12）：PDF 的 AI 撤销改为只能撤销最近的 AI 操作，否则先用普通撤销按顺序撤销之后的编辑。AI 编辑走用户自己的命令，每次编辑是一条普通撤销记录；删除选择性逆操作、回执、预备操作、提交发布和互斥门（源码净删约 4,800 行，测试约 5,800 行）。一个标签里的 AI 运行次数不再有上限。签名文件上的 AI 涂黑会给出提示并拒绝。
- [x] 审查第三步（2026-10-12）：近期改动的约 14.8 万行源码分 21 组逐行细审，另做保存、翻译、外部输入三个跨模块专项，Codex 与 Claude 的代码同一标准；23 个修复分支合并。删掉的：Zotero、Sheets 原生 Rust 引擎（只留 WASM）、低内存构建配置、Docs 的切换窗口和「打开密码」、平台事件总线、Docs 云端工具层、Sheets 的 MCP 桥和无头导出等。修掉的要点：Docs 粘贴的 HTML 能写入编辑器属性和 XML（含横线的 `data-xml`）、打开的文档里颜色值可注入样式和 SVG、`javascript:` 等链接、打不开的 Word 文件会变成可存回原文件的空白文档、AI 编辑能写出无效设计、`.gladoffice` 文件的字重/字体/滤镜可注入 SVG、Sheets 在合并后打不开任何工作簿（合并时发现）、保存竞态与「已保存」标记、在对话框里按 Esc 关错层、OCR 停止后卡死、附件不释放额度、大量界面文字和错误信息不跟随界面语言。多语言模板搜索：词典从 851 扩到 2,822 个概念，补上捷克语和马来语，任何界面语言都能按题材搜到模板。新文字由 Sonnet 子代理译成 20 种语言；106 个文件的重复 `Modified by GladOffice.` 已清理。验证：类型检查、lint、全部单元测试、构建（首屏 57.9 KiB Brotli）、Chromium E2E 全量。
- [x] 审查第四步（2026-10-12）：用真实文件做打开、编辑、保存的往返测试。语料是你自己的文件（Dropbox、Desktop、desktop_old 等）和 LibreOffice 的 QA 文件；工具是四个按需运行的语料测试（设 `CORPUS_DIRS` 才跑，见 `docs/spec/architecture.md`「Corpus round trips」）。修掉 8 个问题：Word 段落 `w:line="0"` 或只有显示用格式时每次保存都被重写（会丢文字旁的线条形状）、编辑内容控件里的标题或列表项（如 Word 书目）存出坏文件、在含嵌套表格的单元格里打字不被保存、单元格有修订记录的属性时存出坏文件；PDF 一个坏批注条目让整页批注都不显示；幻灯片里移动后没有图片的对象（OLE 等）被删掉、日期/时间字段移动后格式变成短日期。
- [x] 往返测试发现的 Sheets 打不开的文件（2026-10-12，`apps/sheets/tests/corpus-findings.test.ts`）：约 9–14 MB 的 CSV（导入改写共享字符串表；约 40 MB 以上的仍超过引擎 64 MiB 单个部件上限）；缩进排版的 ods（calamine 0.36.1 仍有此问题，转换前先去掉段落外的缩进空白；转换器按内容选格式，坏文件报真实错误而不是“无法识别格式”）；含图表工作表的 xlsx（图表工作表不能编辑单元格，保存时原样保留）。
- [ ] 模板重做（2026-10-12 起）：全部 3,369 个旧模板重做，另新增幻灯片到 2,000、网站 1,000、手机 App 800，其余类别补到每类至少 100（合计约 7,750 个）。由 Dot 开 6 个 GPT-6 Astra xhigh worker 按模板工具包做，分批交回补丁包；试做的 10 个在分支 `templates/codex-trial`。新模板和旧模板并存，`packages/templates/remakes.json` 与 `remakes/` 记录新旧对应，你过目、备份后再删旧的。
- [ ] AI 计划（2026-10-14 定，规格见 `docs/spec/ai.md`「Content first and template tools」）：
  1. **演示文稿部分已完成（2026-10-14，分支 `feat/ai-content`）**：「内容优先」生成——模型用 `write_content` 按角色写每页内容（眉标、标题、副标题、日期、正文、要点、引言、署名、联系方式、数字、卡片、人物、备注），不排版；GladOffice 用指定模板、或当前演示文稿自己的设计、或按主题搜出并挑选的模板，用「保留内容」套用，Pretext 算字号；数字和卡片按行平铺（模板里还没有 `collection`）。原来的 `write_design` 保留给自由发挥的请求，系统提示说明何时用哪个。**单页设计、网站、App 也已完成（2026-10-15，分支 `feat/keep-content-web`）**：`write_content` 按文档类型取页面角色（网站的首页、价格、联系等，App 的屏幕角色，设计没有），新增品牌、导航、按钮、价格、时间、地点、页脚等字段，条目可带价格；网站的品牌、导航和页脚只写一次就重复到每页；只在同类模板里挑（设计优先同比例）；应用内、命令行 `design write` 和 MCP 都支持，单元测试用模拟模型。**还要做**：用真实服务商试跑一次整个流程；AI 生成的 E2E（模拟服务商）。
  2. **已完成**：新工具 `template_search`、`apply_template`（默认保留内容，`sampleContent` 用模板示例内容）、`write_content`，应用内（有模板库时）和 MCP 都有；命令行是 `design search`、`design apply-template`、`design write`（只在仓库里能用；不在浏览器时字号按估算缩小）。MCP 工具列表预算从 90 KiB 提到 95 KiB。
  3. 提示缓存：已完成（a3625e257，规格见 `docs/spec/ai.md`「Prompt caching」）。
  4. 「做选择」：`decide()` 接口已完成（ed26ea685）。**已接入**：缺页面角色的幻灯片、搜模板时的推荐、`write_content` 没给模板时挑模板，都在一次 `decide()` 里问；失败或没配服务商就用规则。**还要做**：单独的「判断意图」步骤（现在由模型按系统提示选工具）；命令行和 MCP 的 Jev（现在只用规则，由外部代理自己选）。
  5. 开发阶段用 Jev 复核全部模板的元素角色：和规则推断不一致的交给大模型看渲染图复查。**要你做**：把 TypeSafe 密钥存进本机 `~/.config/typesafe/key`（命令见 2026-10-14 的对话，不要贴进对话或仓库）。
  6. 可选：用户的服务商能生图（OpenAI、Gemini）时，提供「生成配图」填进图片框。
  7. AI 现有的限制：不生成图片（图片框留空）、不联网搜索、没有服务器（页面关了任务就停）、大文档受输出长度限制要分步、各服务商的真实跨域还没用真密钥测过。
- [ ] 模板语义化和翻译（2026-10-14 定，等 Dot 这批五百多个模板导入后开工），按顺序：
  1. 繁体中文改为构建时由简体生成（`opencc-js` 1.4.2，`s2twp`）。界面部分已做（2026-10-14，分支 `feat/zh-tw-opencc`）：手写的 `zh-TW` 词典、`lexicon/zh-Hant.json` 已删，由 `tools/zh-tw.mjs` 生成（不入库），覆盖表见 `docs/spec/i18n.md`「Traditional Chinese」；Docs 的 editor/table 内联繁体并入生成；AI 回复语言指令、语言名、字体等内联 `'zh-TW'` 保留。还要做：原文是繁体的模板改存简体，构建时统一生成繁体。
  2. 元素语义角色：元素上加 `role`（标题、副标题、眉标、正文、要点、引言、署名、数字、日期、地点、按钮、页脚、说明；图片、Logo、图标、图表、表格、视频；集合 `collection` 和条目 `item`），不写的算装饰；页面也带角色（幻灯片的封面、章节、标题加内容等；网站的首屏、功能网格、评价、价格、行动号召、页脚）。已有模板先用规则自动推断，再渲染核对；校验器要求新模板标注。**已完成（2026-10-14）**：4079 个模板全部标注（`tools/infer-roles.mjs`，五轮渲染核对），校验器要求每页至少有一个文字或图片角色，新模板用 `node tools/infer-roles.mjs <slug> --write`。2026-10-14 改进规则（`codex/roles-weak`）：没有项目符号的短行并列也算 `list`；大数字旁的标题不再成 `stat-label`；App 页面按页名、标题和结构分类（标为 `other` 的从 204 降到 4）；活动日期附近的场地和明确的地址算 `location`。全部 4079 个模板按新规则重写角色（669 个文件，只改 `role`；`--authored <目录>` 以标注前的模板为来源，保留作者自己写的角色），校验和包测试通过。仍有误判（如品牌名成 `stat-label`、个别地名成 `heading`）；语料里还没有嵌套的集合（`collection` 数为 0）。可选：配好 TypeSafe 密钥后用 `tools/decide-roles.mjs` 让 Jev 复核。
  3. Slides 套模板时保留原内容：按角色提取文字和图片，挑页面角色相同或最装得下的版式，用新模板样式填入；装不下优先缩小字号，用 Pretext（`@chenglou/pretext` 1.0.0）先算出合适字号，落到页面后由现有的溢出缩字兜底；内容不丢，放不下的移到备注并提示；一步撤销；模板面板缩略图用用户自己的内容渲染。**单页设计、网站和 App 已完成（2026-10-15，分支 `feat/keep-content-web`）**：同类模板（设计配设计、网站配网站、App 配 App）问「应用到所有页面／此页面」，按页面角色或最装得下的页挑选，Pretext 缩字，一步撤销；这些编辑器没有备注，放不下的文字移到紧跟其后的新页（网站长页变高，固定尺寸的页缩字），并提示；带角色的页面上用户自己加的文字框也保留；Design、Web & App 和 Slides 的模板面板缩略图都用当前页的内容渲染（规格 `template-semantics.md`，E2E `design-keep-content.spec.ts`）。**还要做**：按 `section` 分区匹配（模板里还没有分区）；网站按分区和集合导出真正自适应的 HTML。
  4. 模板文字翻译：先做英、法、简中（繁中由 OpenCC 生成），按元素存译文；界面语言有译文就显示译文，没有就显示原文；中文译文按语言换 CJK 字体，每种语言渲染检查溢出。翻译交给 Codex `gpt-6.1-sol` xhigh（进行中，2026-10-14）。
     **已完成（2026-10-15）**：英 2,374、法 3,525、简中 3,727 个模板有译文（Sol 翻译，全部过渲染检查；缩到 70% 仍放不下的先由 Sol 改短，再不行就显示原文；中文里保留原名、地址的条目按原文标点存；字体画不全的混排文字显示原文）。后续：繁中换繁体字体后约 40 处轻微溢出（`check --lang zh-TW` 可查，zh-TW 的字号现在随 zh，要允许 zh-TW 自己的字号或换字体时重测）；中英混排里的阿拉伯文、泰文等按文字类型分别选字体；日文模板被识别为 zh 时没有中文译文。重跑流程的工具在 `../tr-jobs/`（`apply` 之后要跑 `node shorten/apply-shorten.mjs drop`）。
- [x] 合入本机 Codex 重做的 153 个模板（2026-10-13，分支 `templates/local-1000`，你决定全部合入，包括 Claude 评为「明显变差」的 10 个；对照页里的评审结论见 2026-10-12/13 的对话）。新旧模板并存，`packages/templates/remakes/local-codex-1000.json` 记录对应关系。模板目录的预算改为按 Brotli 压缩后大小计（你的决定，见 `docs/spec/quality.md`）。
- [x] 导入 Dot 交回的 2057 个重做模板（2026-10-13，来源 `gladoffice-completed-2057` 源码快照 b56352e，校验和与清单一致）：只取模板 JSON、2,247 张配图、455 个配图源文件、配图清单条目和 `remakes/shard-0…5.json`（原版 → 新模板），快照里其余代码比现在旧，没有导入。删掉 854 个模板里的流程标签（editable、original artwork、artwork、original、practical、material、local、a、and）。新标签带来的 1,297 个搜索概念由 9 个 Sonnet 子代理译成 26 种语言/写法，各语言覆盖率 ≥ 99%。修正搜索：没有模板同时匹配所有词时，漏掉不同词的结果轮流排列，保留类别词的先出（`docs/spec/editors.md`）。共 5,589 个模板，全部通过校验；新模板审计警告 0。对照预览：https://claude.ai/artifact/C47tc13BoWzqHKXVoj5P9p
- [ ] **模板 `styles` 与标签补全——在导入 Dot 的 styles 分支时触发**（你的决定，2026-10-13；规范以 Dot 2026-10-13 的方案为准）。不在本机另写一份实现，等 Dot 的分支交回来时由 Claude 合并并完成以下各项：
  - 模板新增可选的 `styles` 数组，全是稳定 slug，可以多个：媒介和技法（`ink-wash`、`oil-painting`、`woodcut`、`paper-cut`、`bold-outline`……）和视觉风格（`retro`、`art-deco`、`minimalist`……）。判断看整份模板（构图、字体、排版），不只看配图的画法。
  - 共享风格词库：每个 slug 一份 21 种界面语言的名称和各语言搜索别名（如 `ink-wash` 显示「水墨」，「水墨画」也能搜到），翻译只在词库里维护一次，交给 Sonnet 子代理。搜索索引自动并入 `styles` 和 `palette`。
  - `tags`（英文和 `i18n.zh`/`i18n.fr`）补足主题与对象、用途与场景、受众与行业、情绪与气质、显著构图特色、必要的精细颜色描述；约 12–20 个有用标签作为参考，不设硬凑数量的门槛；中法文用本地用户会搜的词；删除与画面不符的旧风格词。不另加 `colors`、`moods`、`purposes`、`keywords` 字段。
  - 搜索验收用真实查询，并带不符合风格的反例：「复古海报」「蓝色水彩婚礼邀请」「儿童卡通课程表」「affiche rétro」「ink wash coffee」。风格词和类别词一样是硬条件：组合查询无结果时，退回的「缺一个词」结果不能丢掉风格词。
  - 合并时要对齐的本机改动：模板站（`tmpl.gladoffice.org`）、按 Brotli 计的目录预算、搜索回退排序、「illustrated」按资产类型派生；Dot 快照里另有一套目录编码（`catalog-codec`、`search-data.bin`），与现在的代码已经分叉，需要取舍。
  - 合并后按渲染图给本机维护的模板补 `styles` 和标签：导入的 2057 个（2026-10-13 时平均 7.1 个英文标签，带风格词的约 8%，按 Claude 的一份约 40 词的风格词表统计）和 Codex 的 153 个。
  - 分工：这 2057 个和 153 个今后以 `main` 为准、由本机维护；Dot 负责它手上的 240 个和以后新做的模板。同一批文件只由一边落盘。
- [x] 删除旧模板（2026-10-13）：3,369 个旧模板里你在勾选页（https://claude.ai/artifact/NU8UGiPudaF9ArGnhQfuWr ）保留 250 个，删除 3,119 个，连同只被它们用到的 36 张配图和源文件。全部 3,369 个连同配图和每页渲染图备份在仓库外 `../old-templates-backup-20261013`。现在共 2,470 个模板（31 类），其中保留的旧模板 84 个没有重制版。`remakes*.json` 里指向已删原版的条目保留，只作记录。git 历史不改写。
- [ ] 往返测试发现、尚未修的问题：幻灯片里改动过的组合（2026-10-14 起）一律原位保存：翻转过的组合、组合自身的名称、链接、动画、透明度有改动、组内增删了对象、组内的视频音频有改动时，组内没改的 SVG、OLE、图表都按原 XML 保留，只写改动的子对象（规格 `docs/spec/pptx-mapping.md`「Saving onto the original」，测试 `packages/pptx-artboard/tests/save-group.test.ts`）。顺带修好：组内对象的动画以前导入时就丢了，组内对象改写后动画也会丢；组合透明度按导出的做法只写进形状的填充（PowerPoint 没有组合透明度，图片和文字的透明度导出本来就丢）。仍整组改写的只剩：没有 `chOff`/`chExt` 的组合、组合本身隐藏、组内对象换了先后次序（编辑器不支持）、嵌套组合里的视频音频有改动；SmartArt 图示导入时也是组合，但原件是 `p:graphicFrame`，改动后仍整个改写成形状。验证：对本机 15 个和 LibreOffice QA 约 560 个演示文稿的每个组合分别改名、改透明度、移动组内对象、删组内对象、加动画后保存，没有新的架构错误，除 SmartArt 外 SVG、OLE、图表数量不变。Word 语料（LibreOffice QA 2,297 个、本机 273 个）不编辑保存已无改写，编辑后只剩 4 个已知差异：3 个是损坏或伪造的压缩包，`tdf171762` 是有意为之（Wingdings 等符号字体的私用区字符转成 Unicode 并去掉字体，Word 显示相同）。较大的 CSV 已能打开（2026-10-15，规格 `docs/spec/editors.md`「Large CSVs」）：引擎直接从 CSV 文本建表（`openCsv`，`apps/sheets/native/xlsx-engine/src/csv_import.rs`），不再先在页面上转成 xlsx 再解析工作表 XML，所以不受 64 MiB 单个部件上限限制；分隔符、编码和数字识别规则与原来的 TypeScript 导入相同（编码改为只用前 1 MiB 打分，40 MB 的 GBK 文件解码从 7 秒降到 0.6 秒）；超过 1,048,576 行或 16,384 列的部分不打开并提示；内存上限为文本 256 MiB、单元格 1000 万个。实测：45 MB、100 万行的 CSV 在 Chromium 里约 6–8 秒显示（原来 13 秒转换后失败），引擎内存 577 MiB；本机 211 MB、320 万行的城市表 5 秒打开前 1,048,576 行。仍未解决：工作表 XML 超过 64 MiB 的 CSV（约 15 MB 以上）只能原样保存，改动后保存会因压缩包部件上限失败，保存出的 xlsx 也无法在 GladOffice 里重新打开（与其他超大 xlsx 相同的限制，需要让保存和打开流式处理大部件）。
- [x] 对抗性审查（2026-10-12）：Codex（GPT-6 Astra xhigh）审查第三步的全部改动，报告 46 项（高 17、中 27、低 2），并由它修复；Claude 核实：每项都有修复前失败的测试（4 项另行核实），全套检查和 Chromium 全量 E2E 通过。要点：保存或 AI 编辑时手工输入被覆盖或误标已保存、图表工作表存出坏文件、CLI 写入失败损坏原件、设计校验可被绕过并触发第三方请求、加密 PDF 生成文件覆盖原件。
- [x] 统一字体系统（2026-10-12，`docs/spec/fonts.md`）：新包 `packages/fonts`（`@gladoffice/fonts`）统一字体目录、加载器、设备字体和共用的 `FontPicker`；Docs、Sheets、PDF、设计、网页与 App、幻灯片的字体选择都分「本设备上」「GladOffice 字体」「本文档中」三组。本设备字体免授权探测常见约 40 种，Chromium 另有「显示本设备上的全部字体」，只在点击时请求权限，拒绝不记住。GladOffice 字体只加载需要的字重和分片。Sheets 打开、选字体、粘贴、AI 编辑、格式刷、加粗、撤销重做都会先加载 GladOffice 字体再重画。所有 PDF 导出和 PDF 编辑器用 `sfntBytes` 嵌入 GladOffice 字体或已授权设备字体的子集（WOFF2 解码不用 eval，许可证禁止嵌入时说明原因），CJK 后备统一改用 GladOffice 的 Noto Sans SC/TC/JP/KR，删掉 PDF 自带的 23.8 MB Noto CJK TTF；HTML/SVG 导出嵌入已授权设备字体；设计文件用设备字体给警告，模板仍只能用 GladOffice 字体。导出提示只列出既没有字体数据、也没有同尺寸替身（Carlito、Caladea、Liberation）的字体。新文字由 Sonnet 子代理译成 20 种语言。同时合入 Sheets 首次打开变小（见下），并修好它带来的问题：首页预取后离线新建表格失败。验证：类型检查、lint、全部单元测试、构建（首屏 58.3 KiB Brotli）、Chromium E2E 全量 585 通过，3 个失败重跑后全部通过（1 个真问题已修，2 个偶发）。
- [x] 模板站（2026-10-13，你的决定：模板放到 `tmpl.gladoffice.org`，满 2 万个文件再开 `tmpl2`，规格见 `docs/spec/architecture.md`「Templates」）：设 `GLADOFFICE_TEMPLATES_URL` 构建时，模板 JSON 和图片写到 `dist-tmpl/`，不再进主站；不设时（开发、测试、CLI、桌面版）照旧打包。Service worker 把打开过的模板存进不随版本删除的缓存，离线也能再打开。`check-web-build` 现在真正检查两个站各自 2 万文件、25 MiB 的上限（规格早就这么写，代码之前没有）。本机实验：主站 127.0.0.1:4174、模板站 4175（同站不同源，与正式环境一致）；实验中发现并修掉 Firefox 下 SW 转发请求带上页面请求头、触发静态站点不应答的 CORS 预检的问题。验证：主站文件 8,176 → 4,713，模板站 3,465；`template-site.spec.ts` Chromium 5/5、Firefox 5/5、WebKit 4/4（离线一项 WebKit 无法模拟，跳过）；模板站模式下 `design.spec.ts` 和 `offline.spec.ts` Chromium 23/23。
- [ ] 字体的后续小项：PDF 编辑器的 `RareHan.ttf.gz` 和 `NotoSans-Regular.ttf` 暂不能删（2026-10-14 核对，见 `docs/spec/fonts.md`）：自带 Noto Sans 的 3,094 个字符里 GladOffice 的 Noto Sans 缺 1,433 个（希腊文扩展、西里尔文、天城文、组合符号等），其中 538 个任何 GladOffice 字体都没有；Rare Han 的 60,317 个扩展 B–F 汉字有 32,212 个没有任何 GladOffice 字体覆盖（Noto Sans SC/TC/JP 只有 0/33/383 个）。要删就得另找覆盖这些字符的字体加入 GladOffice 字体，或接受这些字符无法输入。
- [x] Sheets 首次打开变小（2026-10-12，`perf/sheets-split`）：首次打开的 JS+CSS 从 2,311 KiB 降到 1,702 KiB Brotli（-26%），连同 1,076 KiB 的 xlsx WASM 合计 3,387 → 2,777 KiB（-18%）。只打包英文词典，其他语言按需加载；对话框正文、React 面板（图表格式、选择数据、查找替换、切片器、日程表、监视窗口、AI 选区提问）、EMF/WMF 转换、CSV 管线和 zip 写入、保存计划、数据透视表定义、打印和 PDF 导出都在首次使用时加载；构建时预先算好 Univer 的三个 CJK 字符类，不再打包整套 Unicode 表（`unicode-regex`）。预算 1,792 KiB 写在 `quality.md`，由 `tools/check-web-build.mjs` 检查；`gladoffice-build.json` 新增 `firstOpen`。原定 -40%（含 WASM）达不到：WASM 和渲染工作簿必需的 Univer 部分合计已约 2.4 MB。

## 需要你决定

- [x] PDF：保存后仍能撤销保存前的文字和图片编辑（2026-10-15）。未签名文件保存时不再重新打开写出的文件，编辑器和它的撤销历史原样保留，只记下保存点；撤销后再保存写出撤销后的内容。已签名文件照旧（增量保存保证原字节不变，文字和图片的撤销历史重新开始），并在丢掉撤销记录时提示用户。页面、表单、批注、装饰和 AI 编辑的撤销本来就能跨保存。决定写在 `docs/spec/pdf-parity-plan.md`「Acceptance (2026-10-11)」‡；新提示由 Codex Astra 翻译。验证：单元测试 `tests/app/save-undo.test.tsx`，E2E `pdf-acceptance-undo` 新用例（Chromium、Firefox、WebKit）。
- [ ] 转换器发布：关于页里 LibreOffice 源码链接的措辞。打包好的 `convert/`（393 MB；Writer、Impress、Calc 三个模块各约 127 MB，Brotli 后各约 29 MB）定为放在公开的 GitHub Release 附件上（2026-10-14 你的决定），仓库等以后再建；在那之前放在 `../convert-release-2026-10-14/convert`（2026-10-14 用修好的 `runner.js`/`convert.js` 重新打包，LibreOffice 本身不变；旧的 `convert-release/convert` 约每十个新开的转换丢一个任务，停在“正在转换”，不要再用）。构建时设 `GLADOFFICE_CONVERT_DIR` 指向它。
- [ ] npm 包 `gladoffice`（CLI 和 MCP，名字目前没人占）：是否发布；约 80 MB 的模板库是否随包（现在不随包，`design create --template <id>` 只在仓库里能用）。
- [ ] 各功能对照表里的 `drop?` 提议（`docs/spec/parity/`：Docs 6、外壳与设计 18、Markdown/HTML 11、PDF 5、Sheets 6、Slides 5），每行写了理由。

## 需要你自己做

- [ ] 模板站上线：在 Cloudflare 新建 Pages 项目，绑定 `tmpl.gladoffice.org`，部署 `dist-tmpl/`；主站的部署构建设 `GLADOFFICE_TEMPLATES_URL=https://tmpl.gladoffice.org/`。每次先部署模板站，再部署主站。上线前在真实子域名上跑一次 `e2e/web/template-site.spec.ts`（`*.pages.dev` 预览地址是另一个 site，测不出真实情况）。
- [ ] 建好 GitHub 仓库 `gladoffice/gladoffice` 后推送，第一次跑 macOS 和 Windows 的 CI（`.github/workflows`，从没跑过）。
- [ ] 用真实 API key 测各 AI 服务商的跨域请求（会产生费用）。
- [ ] 在 Chrome 或 Edge 里手动试一次原生文件选择器的原地保存（Playwright 驱动不了系统对话框）。
- [ ] Safari（macOS、iOS）手动检查，包括 Sheets「插入 › 屏幕截图」：本机 Playwright WebKit 播放不了 MediaStream，这条 E2E 在 WebKit 下跳过。
- [ ] 桌面版（你决定暂缓）：恢复时在当前代码上重打 deb，安装后双击一个 .docx 打开、编辑、保存，确认原地保存和文件关联。
- [ ] 界面词典：除英文和繁中外的 19 种语言已对照英文原文和术语表审校（2026-10-14，Codex Astra，`codex/ui-i18n-qa`），改了 4,473 条；发布前仍最好有母语者审校。审校时统一了快捷键名（法语、德语改用 Shift、Esc、Enter、Ctrl，不再用 Maj、Échap、Eingabetaste、Strg）和纸张名（法语统一为 Letter），请母语者确认。英文原文待查：`ribbonProtectDocTip` 写了「打开密码」（next 已支持打开带密码的文件，可能已不过时）；`appNewDocCreated` 写死 AI 面板在左边；`ribbonChartBar`、`ribbonChartTip` 把柱形图叫 bar；`appPivotOverlapSource` 把 `targetCell` 露给用户。

## 待做

- [ ] 模板超过约 7,000 个时，目录（`index.json`）和搜索数据要按类别拆分、按需加载，不再提高预算（`docs/spec/quality.md`）。
- [ ] 功能对照表里仍缺的功能（`docs/spec/parity/`，2026-10-14 逐行复核后剩下的、用户会注意到的差距）：
  - ~~Docs：打开密码、`w:altChunk` 内嵌 HTML、AI 新建文档~~（2026-10-14 已做：`docs-encrypted-files.md`、`docs-alt-chunks.md`、`docs-shared-agent.md`）。剩下：加密文件只在 msoffcrypto-tool 和本仓库里互相验证过，还没用 Word 打开过 GladOffice 重新加密保存的文件；altChunk 的 HTML 经 Markdown 导入，颜色、字体、对齐会丢（html2docx 需要执行脚本文本，CSP 不允许）。
  - Sheets：另存为已能选 xlsx（或 xlsm）、xls、ods（2026-10-14，经转换器）；CSV 仍只能「导出 CSV」，不在另存为里（对照表标 `drop?`，请你定要不要加）。
  - Slides：AI 一键检查拼写、一键翻译当前幻灯片、把演示文稿的样式存成「我的模板」已完成（2026-10-14，`feat/slides-gaps`）。
  - ~~Slides：字号按 PowerPoint 档位增减、取色器的主题色（含深浅变化）、F5/⇧F5/⌘Return 开始放映~~（2026-10-14 已完成）；~~字号框显示 px 而不是磅~~（2026-10-15 已完成：演示文稿里字号框显示磅、可输入半磅（如 10.5），旁边的下拉列表就是 PowerPoint 的字号档位；设计仍用 px）。
  - ~~Code & Text：导出 Word 时 Mermaid 和 WaveDrom 图表成了代码块~~（2026-10-14 已完成：SVG 加 PNG 后备；CLI 用本机 Chrome、Chromium 或 Edge 画，没有时保留代码并给出警告）。
  - ~~Code & Text：`.html` 转 Word~~（2026-10-14 已完成：Code & Text「导出为 Word」经 html2docx 转换版式；`.html` 仍只在 Code & Text 打开，理由见 `docs/spec/editors.md`；CLI 的 HTML 转 Word 仍是 `unsupported`）。
  - ~~Code & Text：新建 Markdown 按第一个标题自动命名~~（2026-10-14 已完成：保存前按第一个标题命名为 `<标题>.md`，标签页标题仍是「未命名」直到保存）。
  - 外壳与首页：已完成（2026-10-14，`feat/shell-gaps`）：最近文件单个移除、星标（清除历史时保留）、按名称排序、设计文件缩略图；标签页拖动和 Ctrl/⌘+Shift+方向键排序；「关于 GladOffice」（命令面板）和 Logo 提示显示版本号；首页模板搜索框；新建设计选尺寸（含自定义）；`#/templates/<id>` 链接与「复制链接」。新 E2E 在 Chromium 和 Firefox 上通过，WebKit 未跑；Slides 的 `.gladoffice` 演示文稿不画缩略图（母版只在编辑器里）。
- [x] Code & Text 的 HTML 预览框（`about:srcdoc`）请求远程图片（2026-10-15，`feat/preview-privacy`）：查明网络面板里的请求其实都被 CSP 拦下（Chromium 标为 `blocked:csp`，没有发出）；但没有应用的响应头时（开发服务器、丢掉 `_headers` 的主机），只靠 meta CSP 时 Firefox 仍会取 `srcset` 图片，WebKit 会为 preconnect 和点击链接建立连接，点链接会让预览框跳到远程页面，HTML 转 Word 在 Firefox 里还会取 SVG 图片、`poster` 和 `background`。现在 HTML、Markdown 预览、打印和 HTML 转 Word 先把 HTML 变成惰性（`apps/code/src/inert-html.ts`：去掉 `meta`/`base`/`link`/框架/对象，URL 属性只留 `data:` 和 `#`，CSS 用浏览器解析后去掉远程 `url()`/`image-set()`/`@import`，预览里的外部链接去掉地址），有内容被去掉时预览上方显示一行提示。E2E `e2e/web/preview-privacy.spec.ts` 用另一端口的本地服务器统计请求和连接，三个引擎都为零。审查：Docs 的 HTML 导入和 altChunk（`template.innerHTML` 惰性解析，非 `data:` 图片变成替代文字）、PDF 的 HTML 转换（白名单清理）无需改动；Sheets 打印页是应用自己生成的 HTML。粘贴（2026-10-15，`feat/docs-paste-privacy`）：在没有响应头的开发服务器上用真实键盘粘贴查明：Docs 正文粘贴 HTML 或 Markdown 本来就不请求（剪贴板 HTML 在惰性文档里解析，schema 只收 `data:` 图片），但远程图片会无声消失；真正的泄漏在浏览器自己处理粘贴的可编辑字段：Docs 嵌套表格单元格、图表标签、目录和域文字，Sheets 文本框（Chromium 取了全部图片、`poster` 和背景），以及 Sheets 表格粘贴（Univer 把粘贴 HTML 的 `<style>` 放进实时页面读规则，`@import` 被请求）。现在：共享的 `@gladoffice/ui/pasted-html`（`linkRemotePictures`：其他网站的图片变成指向它的链接，名为替代文字或文件名，装饰性图片去掉，`@import` 去掉；`pastePlainText`）；Docs 粘贴后显示提示“Pictures from other sites were pasted as links.”（21 种语言）；可编辑字段和 Sheets 文本框只取纯文本；Sheets 在 Univer 的 `_pasteExternal` 之前清理 HTML。Slides/Design/PDF 的文字粘贴本来就只取纯文本，AI 插入内容不支持图片，无需改动；`inert-html.ts` 留在 apps/code（预览要显示 HTML 本身，粘贴只需这一小步）。E2E `e2e/web/paste-privacy.spec.ts`（开发服务器，另一端口的本地服务器统计请求和连接）：Chromium、Firefox 6 项全过；WebKit 的 Linux 剪贴板只留纯文本，Docs HTML 和 Sheets 表格改用携带 HTML 的粘贴事件，测浏览器自身粘贴的 3 项跳过。另见（读代码所得，未验证）：Univer 的 `IMAGE()` 公式用 `new Image()` 加载其 URL，可能请求远程图片（与粘贴无关，未处理）。保存时 `readImageBytes` 只读同源。
- [x] 不带模板站的构建不再把模板、图片和译文分片打成 JS 模块：改为输出到 `dist/templates/`（与 `dist-tmpl` 同样的布局），运行时 fetch，Service Worker 放进 `gladoffice-templates` 缓存（打开过的模板可离线再开）。默认堆恢复 8 GB；峰值内存（`/usr/bin/time -v`，2026-10-15）：不带模板站 6.8 GB（原 11.5 GB），带模板站 6.7 GB（原 9.1 GB，原来也把整套模板载入后才摇掉）。开发服务器和单元测试仍经 `import.meta.glob` 按需读取。
- [ ] 手机窄屏：Docs、PDF、Code & Text 的对话框已完成 390×844 检查与修复，28 条相关 Chromium E2E 通过（`e2e/web/narrow-*-dialogs.spec.ts` 及已有查找、列表、样式用例）。外壳、Sheets、Slides、Design 的对话框由对应分支继续；各编辑器主界面已有窄屏 E2E（`e2e/web/narrow.spec.ts`）。
- [x] Sheets 里仍是 React 的部分（2026-10-14，`feat/sheets-svelte`）：查找替换面板、监视窗口、切片器和日程表面板及其字段选择框、图表格式窗格和「选择数据」都改为 Svelte 5（`apps/sheets/src/chrome/panels/`，字段选择框是 chrome 对话框，选择失败时说明原因），删掉对应的 React 组件和 `useModalDialog`。组件测试 `tests/sheets-panels.test.ts`，E2E `the floating panels open over the grid and act on the workbook`。首次打开 1,704.3 → 1,705.2 KiB Brotli；面板分块 9.4 → 13.6 KiB（按需加载）。React 仍留在 Sheets：控制器 `App.tsx`、网格浮层（图表、图片、交叉高亮、追踪箭头、验证列表）、选区提问，以及 Univer 自身的界面。
- [ ] Sheets 首次打开还可以再小（约 80 KiB Brotli，风险较高）：英文函数说明目录（`@univerjs/sheets-formula/locale/en-US`，约 39 KiB）在首次编辑公式时再加载，需要重新登记函数说明；AI 表面（`ai/`、`plan-operations`、`op-executor` 中只给 AI 用的部分）在首次使用 AI 时加载，需要先把它们和功能区命令分开。
- [ ] 转换器缩小下载（可选）：去掉 JS↔UNO 绑定、试按需加载（`tools/lo-wasm/`）。
- [x] PDF 转 Office 时扫描页接已有的 OCR（2026-10-14）：Word/PowerPoint 使用同源 OCR，在临时副本上用可编辑文字替换扫描页图像，未识别出文字时保留图像；原 PDF 不变，规格见 `docs/spec/pdf-office-ocr.md`。生产预览的 4 条 OCR 验收（`e2e/web/pdf-office-ocr.spec.ts`）及 2 条 PDF 转换回归全部通过，覆盖混合页面、取消、资源失败后重试和真实会议纪要；下载的 Word/PowerPoint 经 LibreOffice 渲染检查可读。PDF 全包 1,319 条单测通过、1 条跳过（2 条超时隔离重跑通过，偶发），类型检查、lint 和格式检查通过。 生产构建及浏览器包图检查通过（首屏 59.9 KiB Brotli）。
- [ ] 依赖告警（2026-10-14）：可安全升级项已完成：`brace-expansion` 5.0.12、`source-map-js` 1.2.2、`katex` 0.18.2（含 Mermaid 的间接依赖）、`@grpc/grpc-js` 1.14.6、`image-size` 2.0.4；已用联网 `bun install` 更新锁文件，`bun audit` 仅余 2 条 high：`braces` 3.0.3（Tailwind CLI 的开发依赖，无官方修复版）和按决定保留的 `node-forge` 1.4.0（PDF 签名验证自行比对规范的 DigestInfo，3 条严格验证测试通过）；KaTeX、Markdown 转 Word、CLI、PPTX 及 Web 共 1,935 条单测通过、PPTX 17 条跳过，CLI 初始化超时单独重跑 2 条通过（偶发）；Code、Markdown、CLI、Web 类型检查及全仓 lint 通过（10 条既有警告）；4191 端口生产包的 Chromium 12 条用例及公式、图表目视检查通过；生产构建及产物检查通过（首屏 JS 59.9 KiB Brotli，gRPC 和 image-size 均未进入浏览器包）；预览已关闭，余下仅待上述两个包发布修复版。
- [ ] 发布前：在最终产物上跑 Lighthouse（目标 ≥95）、三引擎全量和 21 语言布局矩阵；对最终产物复核 `THIRD-PARTY-NOTICES.txt`；`SECURITY.md` 补一个经过确认的漏洞报告渠道。

## 已知限制

- 跨格式另存会丢撤销历史和 AI 对话。
- 幻灯片和设计里的视频、音频以 data URL 存在文档里，超过约 400 MB 的文件插入不了（提示「无法导入」）。要支持需改为单独存放媒体。
- WebKit（Linux）的剪贴板不能带 HTML，对应测试跳过；Playwright WebKit 不能播放 MediaStream，也不能模拟离线导航。
- 本机 WebKit 上 `design.spec.ts` 的「semantic export opens the generated code in Code & Text」失败（Chromium、Firefox 通过），待查。
- 本机负载高时，个别 CPU 密集的单元测试偶尔超时，单独重跑能过。
- Lighthouse 和测速都是在本机回环地址上测的，不代表公网速度。

## 本机环境注意

- `/tmp` 是带用户配额的 tmpfs，长时间 E2E 时 Chromium 会写失败。E2E 请设 `TMPDIR=~/.cache/gladoffice-e2e-tmp`。
- WebKit 需要 `LD_LIBRARY_PATH=~/.local/share/gladoffice-sysdeps/root/usr/lib/x86_64-linux-gnu`；pptx 测试里的 OOXML 校验需要 `xmllint`（同一目录下的 `usr/bin`，见 `AGENTS.md`）。
- 新工作区要先 `bun install`，再从主目录复制已编译的 `packages/xlsx-wasm/generated/`（不在 git 里，重新编译需要 Rust 和 wasm-bindgen）和 `apps/sheets/fixtures/generated/`（E2E 的 Sheets 语料测试要用）。
