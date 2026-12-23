<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice

一套以本地使用为优先的浏览器办公套件，适用于文档、电子表格、演示文稿、PDF、Markdown 和 HTML。首页直接进入工作界面。不需要账号、应用服务器、广告或分析服务。AI 为可选功能，使用你提供的密钥直接连接你选择的服务提供商。

基于 Mainfunc, Inc. 的 GenOffice，采用 Apache-2.0 许可证。原始历史通过 `upstream` 远程仓库保留；准确的基线版本见 UPSTREAM.md。

## 配置开发环境

若要快速克隆，请使用`git clone --filter=blob:none https://github.com/gladoffice/gladoffice`，它只在命令需要时才获取旧提交中的文件。

克隆之后，以及每次拉取之后，请在仓库根目录运行这两条命令：

    bun install            # dependencies
    bun run assets:fetch   # template pictures and hosted fonts

Git中不包含模板图片和托管字体（packs.json将它们固定到[gladoffice/assets](https://github.com/gladoffice/assets)仓库`assets-*`发布版中的资源包），因此只运行`bun install`会缺少这些文件，构建会报错并停止。首次获取会下载约8.5 GB；同一台机器上的其他克隆和worktree会复用已下载的资源包。之后运行`bun run dev`即可启动开发服务器。

## 在 Ubuntu 上构建

使用 Node 22.15+（推荐 24）、Bun 1.4+、Rust 稳定版、wasm32 目标平台以及 wasm-bindgen-cli 0.2.114：

    bun install --frozen-lockfile --ignore-scripts
    rustup target add wasm32-unknown-unknown
    cargo install wasm-bindgen-cli --version 0.2.114 --locked
    NODE_OPTIONS=--max-old-space-size=4096 bun run build

静态网站输出到 `dist/`。请通过 HTTP 服务器提供访问；以文件方式打开 index.html 无法提供所需的模块和 service worker API。生产环境需要 HTTPS。缓存、MIME 类型和响应头配置见 apps/web/STATIC-HOSTING.md。本项目任务没有部署任何网站。

## 文件与隐私

打开本地文件，或将文件拖入套件。在支持的浏览器中使用 File System Access API；Firefox/Safari 则回退到文件选择和显式下载。最近使用的文档、设置和恢复快照存放在浏览器本地的 IndexedDB 中。浏览器存储可能被清除或受到配额限制，因此请为重要文档保留下载副本。离线使用要求相关资源已提前加载并缓存；首次打开编辑器需要加载该编辑器的资源。

AI 密钥默认仅存于内存中，也可由用户明确选择在本地记住。密钥从不发送到 GladOffice 服务器。所选服务提供商会收到你提交的内容，并可能收取 API 使用费用。浏览器或服务提供商的 CORS 策略可能使部分自定义端点无法使用。不要在不可信的托管环境中暴露你的密钥。

## 验证与限制

这是仍在进行的移植，不代表已实现完整的浏览器功能对等。请阅读 docs/perf.md、packages/platform/VERIFY.md、apps/web/README.md 以及各编辑器的 Web README，了解测量结果和明确不支持的原生功能。最终交接报告区分通过、失败和未运行的检查。现有原生源码和测试可能保留在强制执行的浏览器构建依赖图之外，用于对照；Electron、原生 CLI、更新服务和企业版代码都不是 Web 依赖。

    bun run check:web
    bun run test:e2e:web

测试机器必须安装 Playwright 支持的浏览器及 Linux 系统依赖。在运行三浏览器测试套件前，执行 `bunx playwright install --with-deps chromium firefox webkit`。不要将缺少浏览器视为测试通过。

## 许可证

GladOffice 的代码（包括源自上游的代码）采用 Apache-2.0（LICENSE），修改过的上游文件带有标记。模板（`packages/templates`）采用 MIT；图片和音乐库中的乐谱采用 CC0-1.0；仅在网站上出现的文字采用 CC BY-SA 4.0，供复制的提示词采用 CC0-1.0。第三方字体、库和纳入仓库的代码保留各自的版权和许可证。静态发行包随附 NOTICE.md 和生成的第三方声明。企业版 `ee/` 目录已移除。法律归属声明和准确的上游来源均予以保留，即使其中提及原始项目名称。
