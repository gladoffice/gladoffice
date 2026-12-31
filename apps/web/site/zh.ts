// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: '打开{brand}',
  navAbout: '关于',
  navPrivacy: '隐私',
  navLicenses: '许可证',
  navStyles: '风格',
  navHelp: '帮助',
  navDocs: '开发文档',
  opensInNewTab: '在新标签页中打开',

  // Not found (404.html)
  notFoundTitle: '找不到页面',
  notFoundText: '此地址下没有内容。链接可能已过期，或者输入有误。',

  // About
  aboutTitle: '关于{brand}',
  aboutDescription:
    '注重隐私的开源办公应用，浏览器和桌面上都能使用，支持文档、表格、演示文稿、PDF、设计、视频、图片、音乐与乐谱等，无需注册，没有追踪',
  aboutIntro: '{brand}是一款适用于浏览器和桌面的免费开源办公套件。',
  aboutApps:
    '你可以处理文档、电子表格、演示文稿和PDF，制作设计稿、网站和应用原型、视频、图像、矢量图和音乐，也可以编辑音频、代码和文本。',
  aboutNoAccount: '无需账号，不做追踪。',
  aboutOffline: '可离线使用。',
  aboutLocal: '你的文件始终留在你的设备上。',
  aboutFormats: '可打开和保存Word、Excel、PowerPoint和PDF文件。',
  aboutAi:
    '可自行选择是否接入自己的AI服务商。文字识别、去背景（抠图）、物体移除和文本转语音都在你的设备上运行。',
  versionHeading: '版本',
  version: '版本{version}',
  licensesPointer: '源代码、许可证和使用授权：{licenses}。',
  footerLicence: '文本{text} · 图片{pictures} · 代码{code}',
  connectorPointer:
    '你电脑上的AI工具（如Claude Code或Codex）可以通过{connector}在GladOffice中工作。',
  licenseLink: '许可证',
  thirdPartyNotices: '第三方声明',
  noticeLink: '声明',
  converterText:
    '可选转换器使用编译为WebAssembly的LibreOffice打开和保存旧版Office文件和OpenDocument文件（doc、xls、ppt、odt、ods、odp和rtf）。LibreOffice采用Mozilla Public License 2.0许可证。其源代码：{libreoffice}。我们对LibreOffice的修改和构建脚本：{buildScripts}。',
  contactHeading: '联系',
  contactText: '欢迎将问题和建议发送至{email}。',
  privacyPointer: 'GladOffice如何处理你的数据：{privacy}。',

  // Licences & credits
  licensesTitle: '许可与致谢',
  licensesDescription: 'GladOffice、所用资源及你用它创作的作品的许可、使用授权与致谢。',
  openSourceHeading: '开源软件',
  openSourceText:
    'GladOffice是采用Apache License 2.0的开源软件，详见{license}。源代码见{github}。第三方组件适用各自的许可证。',
  ownershipHeading: '你的文件属于你',
  ownershipText: '你创作的文档和其他作品都属于你。我们不主张其中的任何权利。',
  permissionHeading: '为你的作品提供的额外授权',
  permissionText:
    '此外，你使用GladOffice的模板、图片、图标、音乐和音效创作的文档、幻灯片、网站、视频、音乐及其他作品，可用于任何用途，包括商业用途，无需署名，也无需附带任何许可声明。',
  permissionScope: '此授权针对你的作品。字体和第三方组件仍保留各自的许可证。',
  templatesHeading: '模板',
  templatesText: 'GladOffice的模板由其贡献者借助AI制作。',
  websiteTextHeading: '网站文本与提示词',
  websiteText:
    '仅在GladOffice网站上发布的文字，即风格网站上的风格说明和帮助网站上的文章，采用{ccBySa}许可。同时随应用或命令行工具发布的文字（如AI指南和应用内帮助）与代码一样，采用Apache许可证2.0。',
  promptsText: '风格站点和应用中供你复制的提示词，依照{cc0}捐献至公共领域。',
  promptsCheck: '在使用AI根据提示词生成的内容前，请先检查生成结果，包括是否侵犯他人的权利。',
  picturesHeading: '图片',
  picturesText:
    'GladOffice的图片由其贡献者借助AI制作，并依照CC0 1.0通用公共领域贡献声明捐献至公共领域。',
  illustrationsText:
    'SVG素材库中的部分人物插图来自依照CC0 1.0捐献至公共领域的四套作品，分别是Pablo Stanley创作的Humaaans和Open Peeps，以及Kenney创作的Toon Characters 1和Shape Characters。感谢这些作品的作者。为在GladOffice中使用，我们将这些插图重新拆分为独立部件，并进行了骨骼绑定。Open Peeps的人物采用该系列的官方调色板上色。每幅插图的来源均列于{assets}。',
  iconsHeading: '图标',
  iconLibrariesText:
    '图标来自第三方图标库：Phosphor Icons、Octicons和Fluent UI System Icons采用MIT许可证，Lucide采用ISC许可证。完整许可证见{notices}。',
  fontsHeading: '字体',
  fontsText:
    'GladOffice包含的所有字体家族均采用SIL开放字体许可证（SIL Open Font License，OFL）或Apache 2.0许可证，允许嵌入文档。保留字体名称及本地重命名的说明见{notice}和{notices}中的字体许可证。OFL字体文件不得单独出售。',
  musicHeading: '音乐与音效',
  musicIntro: 'GladOffice包含的音乐与音效均以乐谱或合成参数代码保存，而不是录音文件。',
  musicScores:
    '.gladmusic文件保存音符、节奏和乐器选择等音符数据。原创曲目和古典曲目的乐谱文件均采用CC0 1.0通用公共领域贡献，详见{scoreLicense}。',
  musicSources:
    '古典乐谱来自公共领域的印刷谱，以及采用CC0或属于公共领域的数字编码。感谢OpenScore、PDMX、Mutopia及{notice}中列出的其他来源。',
  musicSynth:
    '声音由GladOffice的合成器在你的浏览器中生成，合成器代码采用Apache-2.0许可证。定义乐器音色的参数文件是Apache-2.0软件的一部分。参数根据CC0或公共领域录音拟合，这些录音不随软件分发。来源见{notice}和{assets}。',
  musicEffects:
    '音效由合成器根据代码中定义的合成参数生成，代码采用Apache-2.0许可证。部分参数来自对参考录音的分析，这些录音不随软件分发。详见{assets}中的“Sound effects analysed from recordings”一节。',
  musicExports:
    '你导出或放入演示文稿的音乐和音效属于你的作品，适用前述的额外授权，包括MP3、WAV、FLAC、M4A、PDF/PNG/SVG乐谱和视频。',
  builtOnHeading: '所用项目与源代码',
  builtOnIntro: 'GladOffice主要使用以下的第三方引擎和库（包含但不限于）：',
  builtOnSvelte: 'Svelte（几乎所有UI，除了表格）；',
  builtOnText:
    'Mainfunc, Inc.（Genspark）的GenOffice（Apache-2.0）（文档编辑器，以及.docx、.xlsx和.pptx文件的读取、写入与转换引擎）；',
  builtOnDocs: 'Tiptap和ProseMirror（文档）；',
  builtOnSheets: 'Univer、React、IronCalc和Calamine（表格）；',
  builtOnPdf:
    'PDFium、PDF.js、pdf-lib、Tesseract和QuickJS（用于PDF；Tesseract也用于识别图片中的文字）；',
  builtOnCode: 'CodeMirror、marked、KaTeX和Mermaid（代码与文本）；',
  builtOnMusic: 'VexFlow和tonal（音乐）；',
  builtOnLayout: 'Pretext、opentype.js、HarfBuzz和Mediabunny（排版、字体和视频）；',
  builtOn3d: 'three.js（3D模型和场景）；',
  builtOnPictures:
    'ONNX Runtime、U²-Net（用于去除图片背景）和MI-GAN（用于去除物体和瑕疵；该模型使用Places2数据集训练，数据集作者将其提供给学术研究和教育使用）；',
  builtOnUpscale:
    'Real-ESRGAN（用于放大图片；模型作者使用DF2K和OST图像数据集进行训练，其中DF2K所含的DIV2K“仅供学术研究使用”）；',
  builtOnSpeech:
    'Kokoro、CMUdict、jieba和pypinyin（离线文字转语音；Kokoro中文语音的训练数据已获LongMaoData授权）；',
  builtOnSpeechToText: 'Whisper、Silero VAD和OpenCC（离线语音转文字）；',
  enginesText: '其许可证和署名见{notices}，其他致谢见{notice}。',
  mtxText: 'MicroType Express（MTX）解码器采用MPL-2.0许可证，源代码位于仓库的{mtx}目录。',
  trademarksHeading: '声明',
  trademarksText:
    'GladOffice是独立项目，与Microsoft、Adobe、Genspark等公司或组织没有任何关联。文中提到的Word、Excel、PowerPoint、PDF等名称是其各自所有者的商标，仅用于说明文件格式的兼容性。',
  sourceStatementText:
    '本项目没有对任何私有、非开源软件进行反汇编或逆向工程。项目使用的所有外部代码和库都是自由开源软件，采用宽松许可证（如MIT、Apache 2.0、BSD）或弱copyleft许可证（MPL 2.0），不使用GPL、AGPL、LGPL等强copyleft许可证的代码。',
  copyrightHeading: '版权问题',
  copyrightText: '如有版权问题，请将相关项目及具体情况发送至{email}，以便我们核查。',
  scoreLicenseLink: '乐谱许可（CC0 1.0）',
  assetModificationsLink: '资源修改说明',

  // Connector (connector.html)
  connectorTitle: 'GladOffice连接器',
  connectorDescription: '安装GladOffice连接器。这个小型程序可让你电脑上的AI工具使用GladOffice。',
  connectorIntro:
    '你电脑上的AI工具（如Claude Code、Codex或Cursor）通过同一台电脑上名为GladOffice连接器的小型程序来使用GladOffice。网页或浏览器扩展无法充当这个程序，因此需要在浏览器之外安装一次。',
  connectorInstallHeading: '安装',
  connectorNode:
    '连接器需要Node.js 22.12或更高版本。在终端中运行适用于你系统的命令，即可一次完成浏览器和AI工具的连接设置。',
  connectorMacLinux: 'macOS和Linux',
  connectorWindows: 'Windows（PowerShell）',
  connectorDevelopers: '开发者（npm）',
  connectorAfter:
    '然后重新启动已在运行的AI工具，让它们找到连接器，再在GladOffice浏览器扩展中选择“重试”。',
  connectorRemoveHeading: '移除',
  connectorRemove: '要断开浏览器和AI工具的连接，请运行：',
  connectorReleases:
    '每个GladOffice版本都包含安装脚本（{releases}）。脚本会检查Node.js，然后运行上面的设置命令。',
  copy: '复制',
  copied: '已复制',

  // Privacy
  privacyTitle: '隐私',
  privacyDescription: 'GladOffice不收集你的任何信息。你的文档始终留在你的设备上。',
  privacyIntro:
    'GladOffice在你的浏览器中运行。我们不收集你的任何信息，你的文档始终留在你的设备上。',
  noneHeading: '我们没有什么',
  noneAnalytics: '没有任何形式的分析或统计。',
  noneTracking: '没有广告，也没有社交媒体插件追踪。',
  noneAccounts: '没有账号。',
  noneCookies:
    '不会向服务器发送Cookie或类似数据。GladOffice在浏览器中保存的内容仅用于维持应用运行，包括设置（如语言、主题和你用于批注的姓名）、最近文件列表和恢复副本。这些数据始终保存在当前浏览器中，不会跨设备同步；清除此网站的浏览器数据时，这些数据也会被删除。你可以在设置中将设置导出到文件，也可以选择一并导出存储在浏览器中的文档，之后可重新导入。导出的文件保存在你选择的位置，绝不会包含AI服务商的密钥。网站本身是静态的；应用在你的浏览器中本地运行。',
  noneFonts:
    '没有外部字体。所有字体都托管在我们自己的域名下；我们不使用Google Fonts或任何其他字体服务。',
  noneResources:
    '没有外部资源。模板和其他文件都托管在我们自己的域名下；我们不直接引用或嵌入其他网站的内容。',
  documentsHeading: '你的文档',
  documentsText:
    '你打开、创建和编辑的文档始终留在自己的设备上。除发送给AI服务商的内容（见下文）外，还有两种例外，而且都由你主动发起。如果其他网站向GladOffice发送文件且你同意打开，保存时会将编辑后的文件发回该网站。桌面应用的“手机遥控”会通过局域网将幻灯片和演讲者备注发送到手机，且不加密。最近文件列表以及用于保护未保存内容的恢复副本都保存在浏览器存储空间（IndexedDB）中。离线缓存仅包含应用本身及其从我们自有站点下载的文件（模板、图像、音乐和字体，以及你使用过的转换器、文字识别数据、AI模型和语音），绝不包含你的文档。',
  aiHeading: 'AI',
  aiText:
    'AI默认关闭。配置好自己的AI服务商后，只有在你按下“发送”或启动“翻译文档”“检查拼写”“生成图片”等AI命令时，浏览器才会将内容直接发送给该服务商。“测试连接”和“使用这些设置”会发送一条简短的测试内容。数据不经过我们的服务器，密钥始终留在你的设备上。文字识别、语音识别、去背景（抠图）、使用AI移除物体、智能放大与增强、智能降噪和文本转语音不需要接入服务商：这些功能都在你的设备上运行，所需的模型和数据在首次使用时从我们的自有站点下载，处理的内容始终留在你的设备上。',
  externalHeading: '文档中的外部内容',
  externalText:
    'GladOffice不会加载文档中来自其他网站的外链图片，而是显示占位符或链接，因此打开文档不会连接其他网站。你在Design、Website & App和Slides中自行嵌入的视频、地图等内容，只有在按下“预览”后才会从来源网站加载；导出的网站则会照常加载这些内容。为文档签名并添加时间戳时，只有签名的指纹会发送到你指定的时间戳服务器。',
  publishHeading: 'Publishing a website',
  publishText:
    'When you press Publish, GladOffice sends the website’s files and your access token straight from your device to the service you chose, Cloudflare or GitHub, and to no one else. Nothing is sent before that. Anyone can open the published site, and everyone can see the files of a public repository.',
  publishToken:
    'The token is never part of a document or a settings backup. In the desktop app it is kept in your system’s keychain or, when there is none, only until you close the app. In the web app, which publishes only to GitHub, it is kept in memory until you close or reload the page or, if you choose to remember it, unencrypted in this browser until you clear the site’s data. Forget token removes it at any time.',
  publishKept:
    'The document remembers where the website is: for Cloudflare the account, name and address, for GitHub the repository, branch and folder. The repository also holds the document’s internal id and a list of the website’s files.',
  logsHeading: '服务器日志',
  logsText:
    '本网站由托管在Cloudflare上的静态页面组成；我们不运行自己的服务器，也不保留访问日志。为提供页面和阻止攻击，Cloudflare会依据{cloudflarePolicy}处理每次访问的技术信息（例如IP地址、浏览器信息，以及必要时使用的安全Cookie），这一处理不受我们控制。我们已关闭Cloudflare所有可选的统计功能（例如Web Analytics和浏览器性能洞察），页面中也没有任何分析脚本；控制面板只显示平台内置的汇总数据，绝不显示单个访客的信息。',
  cloudflarePolicy: 'Cloudflare自己的隐私政策',
  logsOtherSites:
    '我们在gladoffice.com下的其他站点（模板站点tmpl…、字体站点font…、图片站点img…、样式站点使用的图片站点thumb…和preview…、桌面版的软件包仓库apt…），以及文档转换器的文件，也采用相同的托管方式。',
  extensionHeading: '浏览器扩展与你电脑上的AI工具',
  extensionText:
    'GladOffice浏览器扩展可按需安装。它只在gladoffice.com上运行，只请求2项权限（与电脑上的程序通信，以及保存扩展自身的设置），不收集任何信息，也不向互联网发送任何内容。它只在GladOffice页面与你电脑上的GladOffice命令行工具之间传递消息。你自行运行的AI工具可以通过该命令行工具读取和编辑页面中打开的文档。只有在页面上允许后才会建立连接；只要有工具保持连接，页面就会显示连接状态，你也可以随时断开连接。桌面应用接受同样的连接，但仅限来自你自己电脑的连接。此类工具会向其AI服务商发送什么，取决于该工具和服务商。',
  extensionSees:
    '你允许这样的工具后，它读取内容时不会再次询问你。其中包括两份列表。GladOffice中已打开的标签页：每个标签页的名称和类型、是否有未保存的更改、可另存的格式，以及正在播放的内容。最近的文件：每个文件的名称、类型、大小和上次更改日期、你是否为它加了星标，以及它是否已打开。这些列表不包含文件里的任何内容。',
  extensionOpenCheck:
    '你电脑上的程序只要用完整路径指明某个文件，无需询问你即可得知该文件是否在GladOffice中打开、是否有未保存的更改。这样它就不会覆盖你的工作成果。',
  extensionLimitedUse:
    'GladOffice Bridge对信息的使用遵守《Chrome Web Store用户数据政策》，包括其中的有限使用（Limited Use）要求。',
  desktopHeading: '桌面应用、移动应用与命令行',
  desktopText:
    '桌面版、手机App和命令行工具均不收集任何数据。应用中的AI按上述方式工作，不同之处在于请求由应用而非浏览器发出，你选择记住的密钥会保存在系统的安全存储区。桌面版大约每天到发布新版本的GitHub检查一次更新，除版本号外不发送任何标识符；你可以在“更新与存储”中选择先收到提示，或完全不检查更新。命令行工具只下载你向它提供地址的图片，以及在命令需要时从我们自有站点下载的模板、音乐、图片和文字识别文件；它的verify-site命令还会读取你指定的站点和GitHub上的发布版本列表。',
  changesHeading: '变更',
  changesText: '本页面内容变更时，我们会更新页面末尾的日期。',
  questionsHeading: '建议与问题',
  questionsText:
    '欢迎在GitHub（{github}）上提交议题或参与讨论，提出建议和问题，也可以发送邮件至{email}。',
  updated: '最后更新：{date}',
} satisfies SiteStrings
