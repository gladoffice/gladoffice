<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice TODO

更新：2026-10-25。状态：第一版只上网页版（含 PWA）；音乐编辑器收尾中，等你建 GitHub 仓库和 Cloudflare 项目后推送、部署。

「Before launch」= 第一版上线前必须做完；「After launch」= 上线后再做。Owner 和 Waiting on Codex 也各分这两小节。每条一行：`- [ ] 一句话 (日期)`，可在同一行加 `— spec: …`、`report: …`、`branch: …`、`commit: …`；细节写进规格、报告和提交，不写在这里。本文件是 `.status/status.js` 的来源（`tools/todo-status.mjs`，git 钩子自动运行）。规则见 [`AGENTS.md`](AGENTS.md)，背景见 [`docs/HANDOVER.md`](docs/HANDOVER.md)，主人的决定见 [`docs/spec/README.md`](docs/spec/README.md)。2026-10-25 之前的详细台账：`git show archive/ledger-20261025:TODO.md`（更早的在 `archive/ledger-20261011`）。

**禁止 push，禁止部署。**

## Before launch

- [ ] Music exports: FLAC, PDF score, SVG/PNG; Classical masterpieces collection (2026-10-25) — branch: feat/music-exports
- [ ] Music editor UI part 2: add/delete/duplicate/move tracks, chord-suggest button, metronome, on-screen piano keyboard, transpose and key/time/tempo/pickup controls (2026-10-25) — spec: docs/spec/music.md#tracks
- [ ] Music tempo in the transport; "Show tempo on the score" toggle, off by default (2026-10-25)
- [ ] CLI `music render` FLAC/PDF/PNG (2026-10-25) — spec: docs/spec/music.md#command-line-and-mcp-phase-2
- [ ] Music: a drum-track click picks a treble pitch (`ScoreView.svelte` `pitchAt`) (2026-10-25)
- [ ] Music: M4A export (AAC through WebCodecs and MP4) (2026-10-24)
- [ ] Auto layout for the 385 websites and apps without it (mostly Dot B; also B07–B10): `to-auto-layout.mjs`, then a hand pass (2026-10-25) — spec: docs/spec/auto-layout.md — report: packages/templates/reports/auto-layout-hand-pass.md
- [ ] Four auto-animate snapshot tests fail on `next` (seen during the B07–B10 import) (2026-10-25)
- [ ] Unit tests failing on `next`: stylepick `picker-subjects` (4,295 manifest pictures without a known subject), CLI `guard` "a template file's images outside the allowed roots are refused" (2026-10-25)
- [ ] Dot B07–B10 follow-ups: 49 cut-outs Dot skipped, 36 held translation files (2026-10-25) — report: packages/templates/reports/dot-b07-b10-import.md
- [ ] First push, assets packs and release `assets-20261018`, after the owner creates the repo (2026-10-18) — branch: feat/assets-packs
- [ ] First GitHub CI run, including macOS and Windows (2026-10-18)
- [ ] Final `build:web`, `check-web-build` and all-browser E2E, once at the end (2026-10-25)
- [ ] One Chromium motion regression from the full E2E run; rerun WebKit when the machine is idle (2026-10-24)
- [ ] Firefox/WebKit queue: `motion*`, `web-present`, `video-export`, `music*`, `slide-sounds`, `textures`, `annotate`, `pdf-*`, `animate-panel`, `stale-chunk`, `font-axes`, `responsive-editor` (2026-10-25)
- [ ] Write the missing E2E: hover-lift, pane splitters, motion policy (2026-10-22) — spec: docs/spec/motion.md
- [ ] Release checks: Lighthouse ≥ 95, 21-language layout matrix, `THIRD-PARTY-NOTICES.txt` review (2026-10-14) — spec: docs/spec/quality.md
- [ ] `SECURITY.md` names `contact@gladoffice.com` once Email Routing works (2026-10-25)
- [ ] 隐私页其余 18 种语言（你审阅英中之后，Sonnet 译）(2026-10-15) — spec: docs/spec/site-pages.md
- [ ] TheGallery 十个网站的页面文字翻译 (2026-10-23) — spec: docs/spec/template-semantics.md
- [ ] 模板翻译遗留：es/ja/ko 描述和标签、125 个简体模板查尺寸、g3245 中文名 (2026-10-22) — spec: docs/spec/template-semantics.md
- [ ] 设计评论员：手修 10 个最吵的模板，全库跑 `critique.mjs` (2026-10-23) — spec: docs/spec/agent-editors.md
- [ ] 搜「满版」的测试不过：补 `full-bleed` 视觉或删标签 (2026-10-20)
- [ ] 负载高时超时的单测：静态 import 大模块或设 `testTimeout` (2026-10-20)
- [ ] English source wording: `ribbonProtectDocTip`, `appNewDocCreated`, chart "bar", `appPivotOverlapSource` (2026-10-15)
- [ ] PPTX 保存：无原幻灯片的版式写成自有形状；`showMasterSp="0"` 仍显示页脚 (2026-10-16)
- [ ] Code & Text 预览：`@\69mport` 不显示外部内容提示 (2026-10-16)
- [ ] pptx-engine 七处只认双引号的读取；另存为的纯文本判断可被骗过 (2026-10-16)
- [ ] `bun audit` 复查 `braces`、`node-forge` (2026-10-14)
- [ ] 部署后：真实模板站上看风格缩略图；`curl -I` 转换器分块并线上开 .doc (2026-10-23) — spec: docs/spec/architecture.md#build-and-hosting
- [ ] Give the 4 romanised Japanese templates Japanese text (Sonnet translates) (2026-10-25)
- [ ] Near-ground cut-out: run a sample for the owner first (2026-10-25) — branch: feat/cutout-near-ground
- [ ] Re-balance the 1,100 library pieces for the compressed master (2026-10-25)
- [ ] Classical: one listening page per batch for the owner (2026-10-25)
- [ ] `feat/responsive-qa`: merge the responsive QA tool or drop it (2026-10-22) — branch: feat/responsive-qa
- [ ] Delete branches already on `next` or obsolete: `feat/music-reorch-labels`, `feat/fonts-zh-i18n`, `codex/key-names-translations`, `fix/e2e-multi-browser` (2026-10-25)

## Owner

### Before launch

- [ ] 在真手机上试音乐编辑器的触摸拖音符和长按 (2026-10-25)
- [ ] 建空的公开仓库 `gladoffice/gladoffice`，确认 `gh auth status`，然后叫我推送 (2026-10-18)
- [ ] Cloudflare Pages：`font0`、`img0`、`img1`、`tmpl0`、主站；按此顺序部署 (2026-10-24) — spec: docs/spec/architecture.md#build-and-hosting
- [ ] Cloudflare：Email Routing `contact@gladoffice.com`；关掉全部可选统计 (2026-10-15)
- [ ] 正式服务器给 `/web-present*` 加 `Cross-Origin-Resource-Policy` 头 (2026-10-24)
- [ ] 转换器包 `convert/` 传到 GitHub Release；看关于页的 LibreOffice 措辞 (2026-10-23)
- [ ] 给一个 AI 服务商的 key，跑通网页内 AI（DeepSeek 或 OpenRouter）(2026-10-24)
- [ ] 试 Claude Code 接入：MCP 文件模式和实时模式 (2026-10-24)
- [ ] 审阅隐私页英文和中文 (2026-10-15)
- [ ] 手动检查：Chrome/Edge 原生保存、Safari（macOS、iOS）(2026-10-15)
- [ ] 在 PowerPoint 里看：手绘线、SVG 填充、空相框、新切换和动画 (2026-10-22)
- [ ] 写信请 TypeSafe 把 `https://gladoffice.com` 加进 CORS 白名单 (2026-10-16)
- [ ] 有空时听一遍全部合成声音的对照页，标 OK 或重做 (2026-10-24)

### After launch

- [ ] 上架 Chrome/Edge 商店后填 `CHROME_STORE_EXTENSION_IDS` (2026-10-17)
- [ ] 决定：发布 npm 包 `gladoffice`；模板库随包还是不随包 (2026-10-14)
- [ ] 决定：什么时候恢复桌面版 (2026-10-17)

## After launch

- [ ] Music: zoom, slow practice playback, a lyrics entry UI (`set_lyric` already works for the AI and MCP) (owner, 2026-10-25) — spec: docs/research/music-editor-gaps.md
- [ ] Music editor: Web MIDI input, real-time recording, piano roll, drum grid, manual clefs (2026-10-25) — spec: docs/research/music-editor-gaps.md
- [ ] Singing voice: a licence-clean robot singer first (2026-10-25) — spec: docs/spec/music.md#later-versions — branch: feat/music-voice
- [ ] `.gladsound` declarative sound documents (2026-10-24) — spec: docs/spec/sound-effects.md#later-gladsound-documents
- [ ] Version 2: MuseScore `.mscz` import and export, clean-room (2026-10-25) — spec: docs/spec/music.md#later-versions
- [ ] Music: co-editing, guitar tab, more accompaniment styles, AI melody (2026-10-25)
- [ ] Game-music instruments: chiptune set first, then woodwinds, whistle, lute, ambience (2026-10-25)
- [ ] Music: accompaniment section overrides in the UI; voices 2–4 click editing (2026-10-24)
- [ ] Ogg Opus in the CLI once Node has an Opus encoder (2026-10-25)
- [ ] `node dist/gladoffice.cjs` run directly also runs `zh-tw.mjs` `main()` (2026-10-25)
- [ ] Video export with an audio track and sound effects (2026-10-23) — spec: docs/spec/editors.md
- [ ] Presenter view plays animations and sounds (2026-10-23)
- [ ] Group applause sounds a little unlike the real thing (owner accepted) (2026-10-24)
- [ ] Responsive v2: height Fill on a column's main axis; "Off" at a breakpoint (2026-10-24) — spec: docs/spec/auto-layout.md
- [ ] Design critic: pictures with transparency count as opaque (2026-10-24)
- [ ] huashu-design ideas: appearance ledger, template-tic warnings, directions first, brand kit (2026-10-23)
- [ ] 动效余项：`descend`、`axis-wave`、未做的材质效果、各批「留下的」 (2026-10-22) — spec: docs/spec/motion.md
- [ ] Dot 重排的模板和后续模板工作合并后，再跑 `auto-animate --v2 --all` (2026-10-22)
- [ ] 界面动效规范、break-ui 压力测试、手机端细节清单 (2026-10-20)
- [ ] 外部 AI 做幻灯片：`addBlock`、本机 ops 文件、版式多套、AI 编辑遮罩 (2026-10-23)
- [ ] AI：沙箱脚本工具、判断意图步骤、生成配图、真实服务商限制 (2026-10-17) — spec: docs/spec/ai.md
- [ ] `window.gladoffice` 页面 API，先做安全评审 (2026-10-23) — spec: docs/spec/architecture.md#build-and-hosting
- [ ] 为 AI 标注：PDF 编辑器 (2026-10-23)
- [ ] 渲染标尺：PDF、Docs、Sheets、Code 的应用内 `render` (2026-10-23)
- [ ] 字体：`RareHan.ttf.gz`、`NotoSans-Regular.ttf` 暂不能删 (2026-10-14) — spec: docs/spec/fonts.md
- [ ] 从右到左 PDF：PDF.js 空格、混排行的基础方向 (2026-10-15)
- [ ] 字宽：保留内容按正常宽度估、PowerPoint 丢轴、`fontVariation` 无界面 (2026-10-22) — spec: docs/spec/editors.md
- [ ] WebKit：用户上传的 `<pattern>` SVG 发虚 (2026-10-20)
- [ ] Sheets：64 MiB 上限下的整表结构改写；批注、切片器存盘 (2026-10-17)
- [ ] Slides：仍整组改写的组合、SmartArt (2026-10-14) — spec: docs/spec/pptx-mapping.md
- [ ] Docs：Word 打开重新加密的文件；altChunk 丢颜色 (2026-10-14)
- [ ] 模板：共享搜索词库、按分区匹配、自适应 HTML (2026-10-17)
- [ ] 手机 App：签名、许可声明、备份规则；文案不提 browser/CORS；大文件写入慢 (2026-10-22) — spec: docs/spec/mobile.md
- [ ] 手机 App：iOS（需要 Mac）；方式 2 经局域网 (2026-10-17)
- [ ] 桌面版恢复：重打 deb，测文件关联和原地保存 (2026-10-17)
- [ ] Firefox 扩展在浏览器里验证 (2026-10-17)
- [ ] 重写 `docs/HANDOVER.md`：音乐、动效、模板站、桥接 (2026-10-25)

## Waiting on Codex

### Before launch

- [ ] 古典第一批剩 56 首（多为管弦）：`music-library/classical/top200/continue2-prompt.md` (2026-10-25)
- [ ] 古典第二批约 270 首：你已暂停，等你说再开 (2026-10-25)
- [ ] Dot B 后续：17 条溢出译文 (2026-10-25)
- [ ] Dot 012–019 后续：4 个日文模板、68 条要改短的译文、词库 (2026-10-21)

### After launch

- [ ] 剩下的 308 个 B 包模板（Codex burst）(2026-10-24)

## Done

- [x] g1238: the studio photo no longer covers the kicker and heading (2026-10-25) — commit: ca67526e72
- [x] gig-poster only on posters; `screen-print` maps to `risograph` (131 templates) (2026-10-25) — commit: e9c250c19d
- [x] Deploy `404.html` per page language (2026-10-25) — spec: docs/spec/site-pages.md — commit: 642f8b4040
- [x] The in-app AI sets font width and variable axes (2026-10-25) — spec: docs/spec/editors.md — commit: 4a3b9484fa
- [x] `apply_template` keeping content re-applies the template's style (also CLI) (2026-10-25) — spec: docs/spec/ai.md — commit: 3be836ddbe
- [x] "Whole file stays original" translation record confirmed (already in place since 2026-10-20) (2026-10-25) — spec: docs/spec/template-semantics.md
- [x] ABC notation in CLI `convert` and `music create --abc` / `create_music` (2026-10-25) — spec: docs/spec/music.md#command-line-and-mcp-phase-2 — commit: 9dfcbe7302
- [x] Dot B07–B10: 120 templates, 298 pictures on `img1` (2026-10-25) — report: packages/templates/reports/dot-b07-b10-import.md
- [x] Music note entry as in Flat, one always-editable score, clipboard, phone bottom sheet (2026-10-25) — spec: docs/spec/music.md#note-entry-and-editing
- [x] `/new/<type>` links with aliases, PWA shortcuts, `_redirects` (2026-10-25) — spec: docs/spec/shell.md
- [x] ABC notation import and export (2026-10-25) — commit: 3baceab26b
- [x] Music in the CLI and MCP (2026-10-25) — commit: 7fa5da558f
- [x] Music progressive playback, seeking, "Preparing sound…" (2026-10-25) — commit: 729bc798b3
- [x] Music core editing ops: tracks, freeze, clipboard, lyrics, harmonizer, metronome (2026-10-25) — commit: 86365ba5e9
- [x] Music schema 4: import fidelity, LilyPond for Mutopia, harmless-deviation rule (2026-10-25) — commit: 4b35ec867c
- [x] Dot B follow-ups (2026-10-25) — commit: b3f01f1ebf
- [x] Gentle master compression and default import mix (2026-10-24) — commit: f996ba49e4
- [x] Pachelbel's Canon restored, the first classical piece (2026-10-24) — commit: 18d05c61c7
- [x] Music mark tools in the editor (2026-10-24) — commit: ef75912a24
- [x] Dot package B: 729 templates, 1,819 pictures, `img1` (2026-10-24) — commit: b3cc081ea4
- [x] MP3 with rusty_mp3 1.0.5 (2026-10-24) — commit: cc2a883fcb
- [x] Full three-browser E2E triage and fixes (2026-10-24) — commit: 0e5cc13c4f
- [x] Library re-orchestration of 1,085 pieces, with follow-ups (2026-10-24) — commit: 3bf60d3b90
- [x] Schema 3 performance marks (2026-10-24) — commit: 4a70049fa2
- [x] Eleven world instruments; erhu redone (2026-10-24) — commit: 979d4f9104
- [x] Music editor, library, slide sounds and formats integrated (2026-10-24) — commit: 3ade2c58dc
- [x] Responsive hand pass: 331 templates (2026-10-24) — commit: 5df2f10216
- [x] Responsive v2: auto layout for websites and apps (2026-10-23) — commit: 6705ce8893
- [x] PDF editor rewritten in Svelte (2026-10-23) — commit: 6b08d37607
- [x] Converter deployable and offline (2026-10-23) — commit: 172022bcf1
- [x] Site metadata: `llms.txt`, `agents.md`, `.glad` schema, sitemap (2026-10-23) — commit: e287bb6769
- [x] Annotate for AI (2026-10-23) — commit: 7644393b08
- [x] Design critic and render rulers (2026-10-23) — commit: 1215b2e757
- [x] Shades and procedural textures (2026-10-23) — commit: 7147cb71d3
- [x] Live MCP fixes; outside AI reconnects after a reload (2026-10-23) — commit: f46d48e938
- [x] Install guide (PWA) (2026-10-23) — commit: 0b58a4f25d
- [x] TheGallery: ten websites (2026-10-23) — commit: 8422317707
- [x] Eight held templates back in the catalogue (2026-10-23) — commit: c33fa02ded
- [x] Dot package A: 913 relaid templates (2026-10-22) — commit: 555c56eb0e
- [x] Video and animated GIF export (2026-10-22) — commit: 58e77e03a5
- [x] Motion batches 2–4, gallery effects, signatures, showcase, viewer policy (2026-10-22) — commit: 16824a4b4f
- [x] Flagship templates with hand-made motion (2026-10-22) — commit: 543b9a0a02
- [x] Mobile app size and Android saving (2026-10-22) — commit: 9c9e36a6b7
- [x] Font width and variable axes (2026-10-22) — commit: 5312888aa9
- [x] Stale lazy chunks reload after a release (2026-10-22) — commit: d0fc81714b
- [x] Website nav link states (2026-10-22) — commit: c57e2783d9
- [x] Motion engine, auto-animate, website Present (2026-10-21) — commit: a5e9e835ec
- [x] Cut-out pilot and bulk run: 844 pages (2026-10-21) — commit: 8a81e33dc1
- [x] Dot deliveries 012–019: 1,460 templates (2026-10-21) — commit: ee85661231
- [x] Search budgets per category; palettes complete (2026-10-21) — commit: 367b51a628
- [x] Style engine and picker; design panel one item at a time (2026-10-20) — commit: 6c370ce893
- [x] Every template classified by style; styles and looks split (2026-10-20) — commit: 7ce687c2d9
- [x] Pictures site `img0`; picture library (2026-10-20) — commit: ef5cadf122
- [x] One colour per document kind (2026-10-20) — commit: c5dda737f7
- [x] Realistic line kinds (2026-10-20) — commit: bb9c9ecc1a
- [x] First template search in about 2 s in every browser (2026-10-20) — commit: 293f7d12e4
- [x] Shaped pictures; fuller tags; styles for all templates (2026-10-19) — commit: 6fe9ec2425
- [x] AI control: workspace tools, screenshots, editor ops, bridge, extension, CLI live mode (2026-10-17) — commit: 979afb5b40
- [x] Desktop and Android AI (2026-10-17) — commit: ae23b28c10
- [x] Dot deliveries 006–011 (2026-10-17) — commit: 6930e2e2fa
- [x] Review findings R1–R7 and follow-ups fixed (2026-10-17) — commit: 94c04a4659
- [x] Renamed to GladOffice; `.glad`; fonts site `font0` (2026-10-15) — commit: 3d1dc067e3
- [x] About and Privacy pages (2026-10-15) — commit: c565a7075b
- [x] Template text in es, ja and ko (2026-10-15) — commit: 040536eefa
