// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: '打开GladOffice',
  navAbout: '关于',
  navPrivacy: '隐私',
  otherLanguages: '此页面的其他语言版本',

  // Not found (404.html)
  notFoundTitle: '找不到页面',
  notFoundText: '此地址下没有内容。链接可能已过期，或者输入有误。',

  // About
  aboutTitle: '关于GladOffice',
  aboutDescription:
    'GladOffice是在浏览器中运行的免费办公套件，无需账号。你的文件始终留在你的设备上。',
  aboutIntro: 'GladOffice是在浏览器中运行的免费办公套件。',
  aboutApps: '提供文档、表格、幻灯片、PDF、设计、网页和App原型、代码和文本功能。',
  aboutNoAccount: '无需账号。',
  aboutOffline: '可离线使用。',
  aboutLocal: '你的文件始终留在你的设备上。',
  aboutFormats: '可打开和保存Word、Excel、PowerPoint和PDF文件。',
  aboutAi: '可选用AI，服务商由你自行配置。',
  versionHeading: '版本',
  version: '版本{version}',
  sourceHeading: '源代码与许可证',
  sourceText: 'GladOffice是开源软件。源代码位于GitHub：{github}。',
  licenseText: 'GladOffice自身的代码采用Apache-2.0许可证；来自其他项目的部分保留各自的许可证。',
  licenseLink: '许可证',
  thirdPartyNotices: '第三方声明',
  noticeLink: '声明',
  converterText:
    '旧版Office文件和OpenDocument文件（doc、xls、ppt、odt、ods、odp和rtf）使用编译为WebAssembly的LibreOffice打开和保存。LibreOffice采用Mozilla Public License 2.0许可证。其源代码：{libreoffice}。我们对LibreOffice的修改和构建脚本：{buildScripts}。',
  contactHeading: '联系',
  contactText: '欢迎将问题和建议发送至{email}。',
  privacyPointer: 'GladOffice如何处理你的数据：{privacy}。',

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
    '不向服务器发送Cookie或类似数据。GladOffice在你的浏览器中保存的内容（语言和主题等设置、最近的文件、恢复副本）仅用于应用运行：这些内容保留在你的浏览器中，绝不在设备之间同步，并会在你清除此网站的浏览器数据时删除。网站本身是静态的；应用在你的浏览器中本地运行。',
  noneFonts:
    '没有外部字体。所有字体都托管在我们自己的域名下；我们不使用Google Fonts或任何其他字体服务。',
  noneResources:
    '没有外部资源。模板和其他文件都托管在我们自己的域名下；我们不直接引用或嵌入其他网站的内容。',
  documentsHeading: '你的文档',
  documentsText:
    '你打开、创建和编辑的文档始终留在你的设备上。最近的文件列表，以及用于保护未保存内容的恢复副本，都保存在你的浏览器存储（IndexedDB）中。离线缓存只保存应用、模板和字体，绝不保存你的文档。',
  aiHeading: 'AI',
  aiText:
    'AI默认关闭。只有在你配置自己的AI服务商并点击“发送”后，内容才会从你的浏览器直接发送给该服务商，并受其隐私政策约束。如果你在AI设置中选择决策服务（通过OpenRouter使用Jev），同样遵循这一规则。我们的服务器不会参与中转，你的密钥始终留在你的设备上。',
  externalHeading: '文档中的外部内容',
  externalText:
    '文档中链接到其他网站的图片不会被加载：GladOffice会显示占位符或链接，因此打开文档绝不会连接其他网站。',
  logsHeading: '服务器日志',
  logsText:
    '本网站由托管在Cloudflare上的静态页面组成；我们不运行自己的服务器，也不保留访问日志。为提供页面和阻止攻击，Cloudflare会依据{cloudflarePolicy}处理每次访问的技术信息（例如IP地址、浏览器信息，以及必要时使用的安全Cookie），这一处理不受我们控制。我们已关闭Cloudflare所有可选的统计功能（例如Web Analytics和浏览器性能洞察），页面中也没有任何分析脚本；控制面板只显示平台内置的汇总数据，绝不显示单个访客的信息。',
  cloudflarePolicy: 'Cloudflare自己的隐私政策',
  logsOtherSites:
    '我们在gladoffice.com域名下的其他网站（模板网站tmpl…、字体网站font…、图片网站img…）和文档转换器的文件也采用相同的托管方式。',
  extensionHeading: '浏览器扩展与你电脑上的AI工具',
  extensionText:
    'GladOffice浏览器扩展是可选的。它只在gladoffice.com上运行，仅申请一项权限（与你电脑上的程序通信），不收集任何信息，也不向互联网发送任何内容。它只在GladOffice页面与你电脑上的GladOffice命令行工具之间传递消息，你自己运行的AI工具可以通过该命令行工具读取和编辑页面中打开的文档。在你于页面上允许之前不会建立任何连接；有工具连接时页面会显示提示，你也可以随时断开。桌面应用接受同样的连接，但仅限来自你自己的电脑。此类工具再向其AI服务商发送什么内容，由该工具及该服务商决定。',
  desktopHeading: '桌面应用、移动应用与命令行',
  desktopText:
    '桌面应用、移动应用和命令行工具不收集任何信息。在应用中，AI的工作方式如上所述，只是请求由应用发出而不是由浏览器发出，你选择记住的密钥保存在系统的安全存储中。命令行工具本身不发起任何网络请求。唯一的例外是可选的AI决策服务，命令行工具只有在你提供密钥后才会使用该服务。',
  changesHeading: '变更',
  changesText: '本页面内容变更时，我们会更新页面末尾的日期。',
  questionsHeading: '建议与问题',
  questionsText:
    '欢迎在GitHub（{github}）上提交议题或参与讨论，提出建议和问题，也可以发送邮件至{email}。',
  updated: '最后更新：{date}',
} satisfies SiteStrings
