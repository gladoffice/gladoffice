#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Traditional Chinese (zh-TW) is generated from Simplified Chinese (zh), never
 * written by hand (docs/spec/i18n.md → Traditional Chinese). Each zh dictionary in
 * SOURCES gets a git-ignored zh-TW sibling; docs/i18n/README.zh-TW.md is written
 * from README.zh-CN.md and committed, because a README must be in the repository.
 *
 * Conversion: OVERRIDES, then OpenCC (opencc-js, Simplified → Taiwan with phrases,
 * i.e. s2twp). Only runs of non-ASCII text are converted, so placeholders,
 * markup, URLs and shortcut names (all ASCII) pass through untouched. In .ts and
 * .json dictionaries only the values change, never the keys.
 *
 *   node tools/zh-tw.mjs          write every target that differs
 *   node tools/zh-tw.mjs --check  exit 1 when a target is missing or stale
 */
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as OpenCC from 'opencc-js/cn2t'
import ts from 'typescript'
import { writeFileUnshared } from './packs/unshared.mjs'

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** zh dictionaries; each one's zh-TW sibling is generated (and listed in .gitignore) */
export const SOURCES = [
  'apps/code/src/i18n/zh.ts',
  'apps/music/src/i18n/zh.ts',
  'apps/scene3d/src/locales/zh.ts',
  'apps/subtitles/src/locales/zh.ts',
  'apps/svg/src/i18n/zh.ts',
  'apps/svg/src/i18n/optimize/zh.ts',
  'apps/svg/src/i18n/trace/zh.ts',
  'packages/music-library/src/i18n/zh.ts',
  'apps/pdf/src/locales/zh.ts',
  'apps/pdf/src/app/shortcuts/locales/zh.ts',
  'apps/sheets/src/chrome/i18n/zh.ts',
  'apps/sheets/src/chrome/shortcuts/locales/zh.ts',
  'apps/sheets/src/renderer/i18n/ai/zh.ts',
  'apps/sheets/src/renderer/i18n/app/zh.ts',
  'apps/sheets/src/renderer/i18n/dialogs/zh.ts',
  'apps/styles-site/src/i18n/zh.ts',
  'apps/web/site/zh.ts',
  'apps/web/src/i18n/zh.ts',
  'apps/web/src/cloud/locales/zh.ts',
  'apps/web/src/open-api/locales/zh.ts',
  'apps/web/src/content/locales/zh.ts',
  'apps/web/src/tools/locales/zh.ts',
  'apps/web/src/tools/calculator/locales/zh.ts',
  'apps/web/src/tools/dates/locales/zh.ts',
  'apps/web/src/tools/qr/locales/zh.ts',
  'apps/web/src/tools/text/locales/zh.ts',
  'apps/web/src/tools/timer/locales/zh.ts',
  'apps/web/src/tools/units/locales/zh.ts',
  'apps/web/src/tools/zones/locales/zh.ts',
  'packages/ai-web/src/agent-attachments-locales/zh.ts',
  'packages/ai-web/src/agent-panel-locales/zh.ts',
  'packages/ai-web/src/agent-panel-pdf-preset-locales/zh.ts',
  'packages/ai-web/src/agent-panel-queue-locales/zh.ts',
  'packages/ai-web/src/agent-panel-sheets-preset-locales/zh.ts',
  'packages/ai-web/src/locales/zh.ts',
  'packages/ai-web/src/picture-locales/zh.ts',
  'packages/ai-web/src/translate-document-locales/zh.ts',
  'packages/artboard/src/i18n/locales/zh.ts',
  'packages/music-library/src/sound/locales/zh.ts',
  'packages/artboard/src/publish/locales/zh.ts',
  'packages/geo/src/city-names/zh.ts',
  'packages/artboard/src/fly-through/space/place-names/zh.ts',
  'packages/cutout/src/locales/zh.ts',
  'packages/tts-ui/src/locales/zh.ts',
  'packages/image-editor/src/locales/zh.ts',
  'packages/ui/src/command-search/locales/zh.ts',
  'packages/ui/src/latex-errors/locales/zh.ts',
  'packages/ui/src/file-menu-locales/zh.ts',
  'packages/ui/src/command-search/aliases/artboard/zh.ts',
  'packages/ui/src/command-search/aliases/audio/zh.ts',
  'packages/ui/src/command-search/aliases/code/zh.ts',
  'packages/ui/src/command-search/aliases/docs/zh.ts',
  'packages/ui/src/command-search/aliases/image/zh.ts',
  'packages/ui/src/command-search/aliases/music/zh.ts',
  'packages/ui/src/command-search/aliases/pdf/zh.ts',
  'packages/ui/src/command-search/aliases/sheets/zh.ts',
  'packages/ui/src/command-search/aliases/svg/zh.ts',
  'packages/image-editor/src/library/locales/zh.ts',
  'apps/web/src/settings/locales/zh.ts',
  'packages/viewer-model/src/locales/zh.ts',
  'packages/viewer-paged/src/locales/zh.ts',
  'packages/viewer-cad/src/locales/zh.ts',
  'packages/image-editor/src/late/locales/zh.ts',
  'apps/music/src/late/locales/zh.ts',
  'packages/docs-core/src/i18n/ai/zh.ts',
  'packages/docs-core/src/i18n/app/zh.ts',
  'packages/docs-core/src/i18n/editor/zh.ts',
  'packages/docs-core/src/i18n/paste/zh.ts',
  'packages/docs-core/src/i18n/ribbon/zh.ts',
  'packages/docs-core/src/i18n/table/zh.ts',
  'packages/stylepick/src/prompt/strings-zh.ts',
  'apps/desktop/native/core/locales/zh.json',
]

/**
 * zh files that exist only once translated; each one's zh-TW sibling is generated (and
 * git-ignored) when it is there: the styles site's design guide and motion guide (styles-site.md, Prompt)
 * the model library's names and tags (scene3d.md, Model library), the SVG samples'
 * (svg-editor.md, Samples) and the SVG asset library's (svg-asset-library.md, Import into
 * the library; the whole folder is a git-ignored pack)
 */
export const OPTIONAL_SOURCES = [
  'apps/styles-site/src/guides/zh.json',
  'apps/styles-site/src/guides/motion/zh.json',
  'packages/model-library/translations/zh.json',
  'apps/svg/samples/translations/zh.json',
  'apps/svg/library/translations/zh.json',
]

/**
 * Interface dictionaries whose zh file comes with their first translation (the viewers
 * and the Audio editor, docs/spec/viewers.md): generated like OPTIONAL_SOURCES once
 * there, with the interface word fixes of SOURCES
 */
export const OPTIONAL_UI_SOURCES = [
  'apps/web/src/convert/recipe-locales/zh.ts',
  'packages/ui/src/ai-mark-locales/zh.ts',
  'packages/ui/src/accessibility-strings/locales/zh.ts',
  'packages/ui/src/doc-info-strings/locales/zh.ts',
  'packages/ui/src/open-errors/zh.ts',
  'packages/ui/src/sign-in-strings/locales/zh.ts',
  'packages/ui/src/sound-output/zh.ts',
  'packages/ebook/src/locales/zh.ts',
  'packages/viewer-archive/src/locales/zh.ts',
  'packages/viewer-font/src/locales/zh.ts',
  'packages/viewer-hex/src/locales/zh.ts',
  'packages/viewer-email/src/locales/zh.ts',
  'packages/viewer-calendar/src/locales/zh.ts',
  'packages/viewer-notebook/src/locales/zh.ts',
  'packages/viewer-video/src/locales/zh.ts',
  'packages/viewer-model/src/locales/zh.ts',
  'apps/audio/src/locales/zh.ts',
  'apps/audio/src/sound-library/locales/zh.ts',
  'apps/styles-site/src/help/i18n/zh.ts',
  'apps/styles-site/src/docs/i18n/zh.ts',
]

export const README = ['docs/i18n/README.zh-CN.md', 'docs/i18n/README.zh-TW.md']

/**
 * The Help site's Simplified Chinese pages (help-site.md, Languages) and the developer docs'
 * (docs-site.md, Languages): every JSON file under each gets a git-ignored twin under
 * `<folder>-TW/`
 */
export const HELP_ZH = 'apps/styles-site/src/help/content/zh'
export const DOCS_ZH = 'apps/styles-site/src/docs/content/zh'
const SITE_PAGES_ZH = [HELP_ZH, DOCS_ZH]

/** Limits an override to the Help and docs pages and those sites' own words */
const SITE_PAGES = {
  test: (path) =>
    SITE_PAGES_ZH.some((folder) => path.startsWith(`${folder}/`)) ||
    path === 'apps/styles-site/src/help/i18n/zh.ts' ||
    path === 'apps/styles-site/src/docs/i18n/zh.ts',
}

/**
 * Limits an override to the interface dictionaries and the Help and docs pages, which name the
 * app's menus and buttons: never template text, names or search terms
 */
const UI = {
  test: (path) =>
    SOURCES.includes(path) || OPTIONAL_UI_SOURCES.includes(path) || SITE_PAGES.test(path),
}

/** the globe's city and place names (fly-through.md, City stops, Places on the globe) */
const CITY_NAMES = {
  test: (path) =>
    path === 'packages/geo/src/city-names/zh.ts' ||
    path === 'packages/artboard/src/fly-through/space/place-names/zh.ts',
}

/**
 * Whole values of single dictionary keys that Taiwan says differently from what the
 * converter gives: `{ [path]: { [key]: { [zh value]: zh-TW value } } }`. The template
 * category Menu is a restaurant menu (Taiwan: cai dan), not a program menu (xuan dan) (owner, 2026-11-02).
 */
export const KEY_VALUES = {
  // the page kind App is an app, not Apply (the overrides' word for the bare Simplified word)
  'packages/artboard/src/i18n/locales/zh.ts': { Menu: { 菜单: '菜單' }, App: { 应用: '應用程式' } },
}

/**
 * Simplified phrase → Traditional phrase, used instead of OpenCC wherever the
 * phrase occurs (longest first, all at once, so one never feeds another). Only
 * for clear OpenCC mistakes in an office-suite UI for Taiwan. A third element
 * limits an entry to sources whose path matches it.
 */
/** @type {[string, string, ({ test: (path: string) => boolean } | RegExp)?][]} */
export const OVERRIDES = [
  // Taiwan writes quotation marks as corner brackets
  ['“', '「'],
  ['”', '」'],
  ['‘', '『'],
  ['’', '』'],
  // spreadsheet terms as Taiwan's spreadsheets name them (OpenCC keeps the mainland words)
  ['单元格', '儲存格'],
  ['工作簿', '活頁簿'],
  ['撤销工作簿保护', '取消保護活頁簿'],
  ['撤消工作表保护', '取消保護工作表'],
  ['数据透视', '樞紐分析'],
  ['透视表', '樞紐分析表'],
  ['透视图', '樞紐分析圖'], // pivot chart; OpenCC splits the word wrongly
  ['切片器', '交叉分析篩選器'],
  ['日程表', '時間表'],
  ['题注', '標號'], // Word's Caption style in Taiwan
  // an installed web app is a program app in Taiwan (the bare Simplified word becomes Apply below)
  ['安装应用', '安裝應用程式'],
  ['已安装的应用', '已安裝的應用程式'],
  ['安装为应用', '安裝為應用程式'],
  ['作为应用安装', '作為應用程式安裝'],
  ['网页应用', '網頁應用程式'],
  ['› 应用 ›', '› 應用程式 ›'],
  ['网站和应用', '網站和應用程式'],
  ['网站、应用', '網站、應用程式'],
  ['就像应用在', '就像應用程式在'], // apps moving between screens
  ['更多信息 › 仍要运行', '其他資訊 › 仍要執行'], // Windows SmartScreen's own labels in Taiwan
  ['抠图', '去背'], // Taiwan's word for cutting out a picture's background
  ['去背景（抠图）', '去背景（摳圖）'], // Remove background's name keeps both words (owner decision, 2026-11-18)
  // a video or animation frame takes Taiwan's own word; book binding keeps its old one
  ['装帧', '裝幀'],
  ['帧率', '影格速率'],
  ['关键帧', '關鍵影格'],
  ['逐帧', '逐格'],
  ['定帧', '定格'],
  ['帧', '影格'],
  ['此系统', '此系統'], // OpenCC reads the pronoun and the first character of system as relation
  ['你系统', '你系統'], // likewise after you
  ['迷你图', '走勢圖'],
  ['分类汇总', '小計'],
  ['求和', '加總'],
  ['函数', '函數'], // OpenCC writes the programming word
  ['查找与引用', '查閱與參照'],
  ['活动单元格', '作用中儲存格'],
  ['柱形图', '直條圖'],
  ['返回', '傳回', /apps\/sheets\//], // function help; elsewhere it can mean go back
  ['区域', '範圍', /apps\/sheets\//], // a cell range; elsewhere it can mean an area
  // rows and columns: Taiwan names a row with the mainland's column word and a column
  // with a third word; only phrases that cannot mean a line of text
  ['标题行', '標題列'],
  ['汇总行', '合計列'],
  ['合计行', '合計列'],
  ['镶边行', '帶狀列'],
  ['镶边列', '帶狀欄'],
  ['第一列', '第一欄'],
  ['最后一列', '最後一欄'],
  ['插入行', '插入列'],
  ['插入列', '插入欄'],
  ['删除行', '刪除列'],
  ['删除列', '刪除欄'],
  ['选择行', '選取列'],
  ['选择列', '選取欄'],
  ['整行', '整列'],
  ['整列', '整欄'],
  ['调整', '調整'], // adjust: keeps the whole-row and whole-column phrases from matching inside it
  ['列宽', '欄寬'],
  ['行高', '列高', /apps\/sheets\/|packages\/docs-core\//], // elsewhere it is line height
  ['行和列', '列和欄'],
  ['行列', '列與欄'],
  ['行号列标', '列號欄標'],
  ['列标', '欄標'],
  ['行维度', '列維度'],
  ['列维度', '欄維度'],
  ['行字段', '列欄位'],
  ['单行或单列', '單列或單欄'],
  ['行/列', '列/欄'],
  ['列', '欄', /apps\/code\//], // the status bar's line and column
  // Sheets: the mainland row character alone becomes Taiwan's row word, and the
  // mainland column character alone Taiwan's column word; the longer words below
  // that are neither rows nor columns keep theirs (the longest match wins)
  ['行', '列', /apps\/sheets\//],
  ['列', '欄', /apps\/sheets\//],
  ['执行', '執行', /apps\/sheets\//],
  ['进行', '進行', /apps\/sheets\//],
  ['运行', '執行', /apps\/sheets\//],
  ['行为', '行為', /apps\/sheets\//],
  ['行动', '行動', /apps\/sheets\//],
  ['银行', '銀行', /apps\/sheets\//],
  ['旅行', '旅行', /apps\/sheets\//],
  ['出行', '出行', /apps\/sheets\//],
  ['流行', '流行', /apps\/sheets\//],
  ['发行', '發行', /apps\/sheets\//],
  ['平行', '平行', /apps\/sheets\//],
  ['换行', '換行', /apps\/sheets\//],
  ['行距', '行距', /apps\/sheets\//],
  ['自行', '自行', /apps\/sheets\//],
  ['另行', '另行', /apps\/sheets\//],
  ['可行', '可行', /apps\/sheets\//],
  ['现行', '現行', /apps\/sheets\//],
  ['实行', '實行', /apps\/sheets\//],
  ['例行', '例行', /apps\/sheets\//],
  ['行业', '行業', /apps\/sheets\//],
  ['系列', '系列', /apps\/sheets\//],
  ['排列', '排列', /apps\/sheets\//],
  ['序列', '序列', /apps\/sheets\//],
  ['并列', '並列', /apps\/sheets\//],
  ['下列', '下列', /apps\/sheets\//],
  ['列出', '列出', /apps\/sheets\//],
  ['列举', '列舉', /apps\/sheets\//],
  ['罗列', '羅列', /apps\/sheets\//],
  ['队列', '佇列', /apps\/sheets\//],
  ['数列', '數列', /apps\/sheets\//],
  // Office words as Taiwan's Microsoft Office says them
  ['替换', '取代'],
  ['重做', '取消復原'],
  ['当前', '目前'],
  ['版本历史记录', '版本歷程記錄', UI],
  ['形状', '圖案'],
  ['恢复副本', '復原副本'],
  ['恢复', '還原'],
  ['匹配', '符合'],
  ['高亮', '醒目提示'],
  ['演讲者备注', '講者備忘稿'],
  ['箭头', '箭號'],
  ['拆分', '分割'],
  ['填充颜色', '填滿色彩'],
  ['填充', '填滿'],
  ['边框', '框線'],
  ['主页', '首頁'],
  ['文件名', '檔案名稱'],
  ['更改', '變更'],
  ['主题颜色', '佈景主題色彩'],
  ['返回了错误', '傳回了錯誤'],
  // general software words Taiwan says differently
  ['幻灯片', '投影片'],
  ['选区', '選取範圍'], // selection
  ['所选区域', '所選範圍'], // these two read as selected + range, not selection
  ['筛选区域', '篩選範圍'],
  ['提取', '擷取'], // extract
  ['文本框', '文字方塊'],
  ['文本', '文字'],
  ['模板', '範本'],
  ['列表框', '清單方塊'],
  ['列表', '清單'],
  ['页面布局', '版面配置'],
  ['布局', '版面配置'],
  ['项目符号', '項目符號'], // bullets; OpenCC writes the word for project
  ['脚注', '註腳'],
  ['尾注', '章節附註'],
  ['页边距', '邊界'],
  ['边距', '邊界'],
  ['下划线', '底線'],
  ['字号', '字型大小'],
  ['双击', '按兩下'],
  ['单击', '按一下'],
  ['拖动', '拖曳'],
  ['滚动', '捲動'],
  ['选中', '選取'],
  ['新建', '新增'],
  ['居中', '置中'],
  ['纵向', '直向'],
  ['证书', '憑證'],
  ['批注', '註解'],
  ['会话', '工作階段'],
  ['捕获', '擷取'],
  ['手柄', '控點'],
  ['工具栏', '工具列'],
  ['宏', '巨集'],
  ['账号', '帳號'],
  ['账户', '帳戶'],
  ['退出登录', '登出'],
  ['质量', '品質'], // quality; OpenCC's word means mass in Taiwan
  ['权限', '權限'], // permissions; OpenCC writes a rare longer word
  ['快捷键', '快速鍵'],
  ['自定义', '自訂'],
  ['访问', '存取'], // access (a file, the network), not a visit
  ['查找', '尋找'], // find; OpenCC writes the word for query
  ['撤销', '復原'], // undo; unprotecting a workbook or sheet has its own phrases above
  ['另存为', '另存新檔'],
  ['另存为图片', '另存為圖片'],
  ['图片另存为', '圖片另存為'],
  ['无法另存为', '無法另存為'],
  ['另存为 PDF', '另存為 PDF'],
  ['另存为PDF', '另存為PDF'], // the print dialog's destination
  ['另存为.', '另存為.'], // save as .xls
  ['另存为新', '另存為新'], // save the pages as a new PDF
  ['另存为模板', '另存為範本'],
  ['图像另存为', '影像另存為'],
  // apply has its own word in Taiwan; the app (application) keeps the old one
  ['应用', '套用'],
  // On the About and Privacy pages the word above is always the app, never Apply. This entry must
  // come after the one above: of two entries for the same phrase, the later one wins.
  ['应用', '應用程式', /apps\/web\/site\//],
  ['桌面应用', '桌面應用程式'],
  ['移动应用', '行動應用程式'],
  ['钥匙串应用', '鑰匙串應用程式'],
  ['应用会自行', '應用程式會自行'],
  ['应用原型', '應用程式原型'],
  ['应用程序', '應用程式'],
  ['应用服务器', '應用程式伺服器'],
  ['网页与应用', '網頁與應用程式'],
  ['网站与应用', '網站與應用程式'],
  ['手机应用', '手機應用程式'],
  ['应用界面', '應用程式介面'],
  ['此应用', '此應用程式'],
  ['其他应用', '其他應用程式'],
  ['哪个应用', '哪個應用程式'],
  ['应用和编辑器', '應用程式和編輯器'],
  ['应用的离线', '應用程式的離線'],
  // not the bare phrase: the packed SVG library (packs.json) was generated without it
  ['在应用窗口', '在應用程式視窗'],
  ['“应用”设置', '「應用程式」設定'],
  ['应用才会', '應用程式才會'],
  ['第三方应用', '第三方應用程式'],
  ['播放器和应用', '播放器和應用程式'],
  ['应用放置', '應用程式放置'],
  ['应用会向', '應用程式會向'],
  ['数字签名', '數位簽章'],
  // group; combo chart, combo box, font pairing and combining pages keep their own words
  ['组合', '群組'],
  ['组合图', '組合圖'],
  ['组合框', '下拉式方塊'],
  ['字体组合', '字型組合'],
  ['组合页面', '組合頁面'],
  // interface words as Taiwan's Office and Canva say them; template text keeps OpenCC's
  ['跟踪', '追蹤', UI], // tracking; OpenCC writes the word for stalking
  ['简报', '電子報', UI], // newsletter, kept apart from Taiwan's word for a presentation
  ['帖子', '貼文', UI],
  ['社交帖子', '社群貼文', UI],
  ['社交媒体', '社群媒體', UI],
  ['高级', '進階', UI],
  ['导航', '導覽', UI],
  ['水印', '浮水印', UI],
  ['全屏', '全螢幕', UI],
  ['演示者视图', '簡報者檢視畫面', UI],
  ['母版', '母片', UI],
  ['版式', '版面配置', UI],
  ['艺术字', '文字藝術師', UI],
  ['占位符', '預留位置', UI],
  ['像素', '像素', UI], // OpenCC writes the camera word
  ['饼图', '圓形圖', UI],
  ['条形图', '橫條圖', UI],
  ['面积图', '區域圖', UI],
  ['散点图', '散佈圖', UI],
  ['未获准', '未獲准'], // not allowed; OpenCC writes the character for accurate
  // OpenCC's phrase table picks a computing sense the interface does not mean
  ['类型', '類型', UI], // a kind (chart, file, line type); OpenCC writes the data-type word
  ['扩展', '擴展', UI], // OpenCC writes the word for extension package, even for widening a range
  ['扩展名', '副檔名', UI],
  ['浏览器扩展', '瀏覽器擴充功能', UI],
  ['脚本和扩展', '指令碼和擴充功能', UI], // browser extensions
  ['循环', '循環', UI], // looped playback; OpenCC writes the programming loop
  ['指针摆', '指針擺', UI], // a gauge needle swings; OpenCC writes the mouse pointer
  ['参数', '參數', /apps\/web\//], // synthesis parameters; elsewhere a function argument
  ['查询参数', '查詢參數', UI], // a URL's query parameters
  ['发布', '發布', UI], // publish a post; OpenCC writes a software release
  ['镜像', '鏡像', UI], // mirrored margins; OpenCC writes a disk image
  ['连接器', '連接器', UI], // the GladOffice connector; OpenCC writes a linker word
  ['光带宽度', '光帶寬度', UI], // the width of a band of light; OpenCC reads bandwidth
  ['首行为', '首列為', /apps\/sheets\//], // the first row is the header, not behaviour
  ['图标组合', '圖示組合', UI], // an icon set, not a group
  ['域代码', '功能變數代碼', UI], // Word's field codes as Taiwan's Word names them
  ['字段代码', '欄位代碼', UI], // header and footer codes (&P), not program code
  ['^代码', '^代碼', UI], // find codes such as ^p
  ['自定义代码', '自訂代碼', /apps\/sheets\//], // a custom number format code
  // City names as used in Taiwan
  ['阿比让', '阿必尚', CITY_NAMES],
  ['阿布扎比', '阿布達比', CITY_NAMES],
  ['阿布贾', '阿布加', CITY_NAMES],
  ['亚的斯亚贝巴', '阿迪斯阿貝巴', CITY_NAMES],
  ['亚历山大港', '亞歷山卓', CITY_NAMES],
  ['塔那那利佛', '安塔那那利佛', CITY_NAMES],
  ['阿什哈巴德', '阿什哈巴特', CITY_NAMES],
  ['阿斯马拉', '阿斯瑪拉', CITY_NAMES],
  ['班吉', '班基', CITY_NAMES],
  ['班珠尔', '班竹', CITY_NAMES],
  ['巴塞罗那', '巴塞隆納', CITY_NAMES],
  ['巴斯特尔', '巴士地', CITY_NAMES],
  ['贝尔格莱德', '貝爾格勒', CITY_NAMES],
  ['贝尔莫潘', '貝爾墨潘', CITY_NAMES],
  ['伯尔尼', '伯恩', CITY_NAMES],
  ['布隆方丹', '布隆泉', CITY_NAMES],
  ['布拉迪斯拉发', '布拉提斯拉瓦', CITY_NAMES],
  ['布拉柴维尔', '布拉薩市', CITY_NAMES],
  ['布里奇敦', '橋鎮', CITY_NAMES],
  ['堪培拉', '坎培拉', CITY_NAMES],
  ['加拉加斯', '卡拉卡斯', CITY_NAMES],
  ['卡斯特里', '卡斯翠', CITY_NAMES],
  ['金奈', '清奈', CITY_NAMES],
  ['基希讷乌', '基西紐', CITY_NAMES],
  ['科伦坡', '可倫坡', CITY_NAMES],
  ['科纳克里', '柯那克里', CITY_NAMES],
  ['达喀尔', '達卡', CITY_NAMES],
  ['达累斯萨拉姆', '三蘭港', CITY_NAMES],
  ['吉布提市', '吉布地市', CITY_NAMES],
  ['多多马', '杜篤瑪', CITY_NAMES],
  ['多哈', '杜哈', CITY_NAMES],
  ['迪拜', '杜拜', CITY_NAMES],
  ['杜尚别', '杜桑貝', CITY_NAMES],
  ['佛罗伦萨', '佛羅倫斯', CITY_NAMES],
  ['弗里敦', '自由城', CITY_NAMES],
  ['富纳富提', '富那富提', CITY_NAMES],
  ['哈博罗内', '嘉柏隆里', CITY_NAMES],
  ['乔治敦', '喬治城', CITY_NAMES],
  ['危地马拉城', '瓜地馬拉市', CITY_NAMES],
  ['霍尼亚拉', '荷尼阿拉', CITY_NAMES],
  ['伊斯兰堡', '伊斯蘭馬巴德', CITY_NAMES],
  ['伊斯坦布尔', '伊斯坦堡', CITY_NAMES],
  ['约翰内斯堡', '約翰尼斯堡', CITY_NAMES],
  ['喀布尔', '喀布爾', CITY_NAMES],
  ['卡拉奇', '喀拉蚩', CITY_NAMES],
  ['金沙萨', '金夏沙', CITY_NAMES],
  ['拉各斯', '拉哥斯', CITY_NAMES],
  ['利伯维尔', '自由市', CITY_NAMES],
  ['利隆圭', '里朗威', CITY_NAMES],
  ['卢布尔雅那', '盧比安納', CITY_NAMES],
  ['卢萨卡', '路沙卡', CITY_NAMES],
  ['马朱罗', '馬久羅', CITY_NAMES],
  ['马累', '馬列', CITY_NAMES],
  ['马那瓜', '馬拿瓜', CITY_NAMES],
  ['麦纳麦', '麥納瑪', CITY_NAMES],
  ['马普托', '馬布多', CITY_NAMES],
  ['马塞卢', '馬賽魯', CITY_NAMES],
  ['姆巴巴内', '墨巴本', CITY_NAMES],
  ['墨西哥城', '墨西哥市', CITY_NAMES],
  ['摩加迪沙', '摩加迪休', CITY_NAMES],
  ['蒙得维的亚', '蒙特維多', CITY_NAMES],
  ['蒙特利尔', '蒙特婁', CITY_NAMES],
  ['马斯喀特', '馬斯開特', CITY_NAMES],
  ['恩贾梅纳', '恩加美納', CITY_NAMES],
  ['内罗毕', '奈洛比', CITY_NAMES],
  ['拿骚', '拿索', CITY_NAMES],
  ['内比都', '奈比多', CITY_NAMES],
  ['尼亚美', '尼阿美', CITY_NAMES],
  ['尼科西亚', '尼古西亞', CITY_NAMES],
  ['努瓦克肖特', '諾克少', CITY_NAMES],
  ['努库阿洛法', '努瓜婁發', CITY_NAMES],
  ['巴拿马城', '巴拿馬市', CITY_NAMES],
  ['帕拉马里博', '巴拉馬利波', CITY_NAMES],
  ['波德戈里察', '波多里察', CITY_NAMES],
  ['路易港', '路易士港', CITY_NAMES],
  ['莫尔兹比港', '莫士比港', CITY_NAMES],
  ['波多诺伏', '波多諾佛', CITY_NAMES],
  ['比勒陀利亚', '普利托利亞', CITY_NAMES],
  ['普里什蒂纳', '普里斯提納', CITY_NAMES],
  ['布特拉加亚', '布城', CITY_NAMES],
  ['拉姆安拉', '雷馬拉', CITY_NAMES],
  ['雷克雅未克', '雷克雅維克', CITY_NAMES],
  ['利雅得', '利雅德', CITY_NAMES],
  ['罗索', '羅梭', CITY_NAMES],
  ['圣迭戈', '聖地牙哥', CITY_NAMES],
  ['圣何塞', '聖荷西', CITY_NAMES],
  ['萨那', '沙那', CITY_NAMES],
  ['圣地亚哥', '聖地牙哥', CITY_NAMES],
  ['圣多明各', '聖多明哥', CITY_NAMES],
  ['萨拉热窝', '塞拉耶佛', CITY_NAMES],
  ['斯科普里', '史高比耶', CITY_NAMES],
  ['索非亚', '索菲亞', CITY_NAMES],
  ['悉尼', '雪梨', CITY_NAMES],
  ['特古西加尔巴', '德古西加巴', CITY_NAMES],
  ['突尼斯市', '突尼斯市', CITY_NAMES],
  ['瓦杜兹', '瓦都茲', CITY_NAMES],
  ['雅温得', '雅溫德', CITY_NAMES],
  ['埃里温', '葉里溫', CITY_NAMES],
  ['萨格勒布', '札格瑞布', CITY_NAMES],
  ['艾哈迈达巴德', '阿默達巴德', CITY_NAMES],
  ['贝洛奥利藏特', '美景市', CITY_NAMES],
  ['卡尔加里', '卡加利', CITY_NAMES],
  ['哥德堡', '哥特堡', CITY_NAMES],
  ['休斯敦', '休士頓', CITY_NAMES],
  ['伊兹密尔', '伊茲米爾', CITY_NAMES],
  ['明尼阿波利斯', '明尼亞波利斯', CITY_NAMES],
  ['那不勒斯', '拿坡里', CITY_NAMES],
  ['波尔图', '波多', CITY_NAMES],
  ['阿雷格里港', '愉港', CITY_NAMES],
  ['浦那', '普恩', CITY_NAMES],
  ['塞维利亚', '塞維亞', CITY_NAMES],
  ['都灵', '杜林', CITY_NAMES],
  // Place names as used in Taiwan
  ['澳大利亚', '澳洲', CITY_NAMES],
  ['孟加拉国', '孟加拉', CITY_NAMES],
  ['百慕大', '百慕達', CITY_NAMES],
  ['波斯尼亚和黑塞哥维那', '波士尼亞與赫塞哥維納', CITY_NAMES],
  ['英属维尔京群岛', '英屬維京群島', CITY_NAMES],
  ['刚果（布）', '剛果（布拉薩）', CITY_NAMES],
  ['塞浦路斯', '賽普勒斯', CITY_NAMES],
  ['刚果（金）', '剛果（金夏沙）', CITY_NAMES],
  ['吉布提', '吉布地', CITY_NAMES],
  ['斯威士兰', '史瓦帝尼', CITY_NAMES],
  ['法属波利尼西亚', '法屬玻里尼西亞', CITY_NAMES],
  ['根西岛', '根息島', CITY_NAMES],
  ['印度尼西亚', '印尼', CITY_NAMES],
  ['马恩岛', '曼島', CITY_NAMES],
  ['吉尔吉斯斯坦', '吉爾吉斯', CITY_NAMES],
  ['马拉维', '馬拉威', CITY_NAMES],
  ['马里', '馬利', CITY_NAMES],
  ['马耳他', '馬爾他', CITY_NAMES],
  ['黑山', '蒙特內哥羅', CITY_NAMES],
  ['蒙特塞拉特', '蒙哲臘', CITY_NAMES],
  ['朝鲜', '北韓', CITY_NAMES],
  ['北马里亚纳群岛', '北馬利安納群島', CITY_NAMES],
  ['圣巴泰勒米', '聖巴瑟米', CITY_NAMES],
  ['圣赫勒拿', '聖海蓮娜', CITY_NAMES],
  ['圣皮埃尔和密克隆群岛', '聖皮埃與密克隆群島', CITY_NAMES],
  ['索马里', '索馬利亞', CITY_NAMES],
  ['韩国', '南韓', CITY_NAMES],
  ['圣多美和普林西比', '聖多美普林西比', CITY_NAMES],
  ['汤加', '東加', CITY_NAMES],
  ['特克斯和凯科斯群岛', '土克凱可群島', CITY_NAMES],
  ['阿联酋', '阿聯', CITY_NAMES],
  ['瓦利斯和富图纳', '瓦利斯與富圖那', CITY_NAMES],
  ['台湾', '台灣', CITY_NAMES], // as packages/i18n/src/region-name.ts names it
  // composers' names where Taiwan's usual transliteration differs (owner, 2026-12-12)
  ['帕赫贝尔', '帕海貝爾', /packages\/music-library\/composers\//],
  // Template text is content, not commands: there the two words above mean an app or a
  // use and a combination, never Apply or Group. These come last, so they win (see above).
  ['应用', '應用', /packages\/templates\//],
  ['组合', '組合', /packages\/templates\//],
  // The SVG and music libraries' names and descriptions speak of apps, never of Apply.
  ['应用', '應用程式', /(?:apps\/svg\/library|packages\/music-library)\/translations\//],
  // The Help and docs pages say app far more often than Apply; OpenCC's word reads as both.
  ['应用', '應用', SITE_PAGES],
]

let converter
const matchers = new Map()
/** OVERRIDES that apply to `path`, as one longest-first alternation */
function overridesFor(path) {
  if (!matchers.has(path)) {
    const entries = OVERRIDES.filter(([, , only]) => !only || only.test(path))
    const table = new Map(entries.map(([from, to]) => [from, to]))
    const keys = [...table.keys()].sort((a, b) => b.length - a.length)
    const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    matchers.set(path, { table, pattern: new RegExp(keys.map(escape).join('|'), 'g') })
  }
  return matchers.get(path)
}

/**
 * OVERRIDES, then OpenCC s2twp on the non-ASCII runs of the rest of `text`.
 * `path` is the source file, for overrides limited to some files; `key` is the
 * dictionary key the text belongs to, for KEY_VALUES.
 */
export function toTraditional(text, path = '', key = '') {
  // a string literal arrives with its quotes
  const quoted = /^(['"`])([^]*)\1$/.exec(text)
  const fixed = key ? KEY_VALUES[path]?.[key]?.[quoted ? quoted[2] : text] : undefined
  if (fixed !== undefined) return quoted ? quoted[1] + fixed + quoted[1] : fixed
  const { table, pattern } = overridesFor(path)
  let out = ''
  let last = 0
  for (const match of text.matchAll(pattern)) {
    out += s2twp(text.slice(last, match.index)) + table.get(match[0])
    last = match.index + match[0].length
  }
  return out + s2twp(text.slice(last))
}

/** OpenCC s2twp alone, on the non-ASCII runs of `text` */
export function s2twp(text) {
  converter ??= OpenCC.Converter({ from: 'cn', to: 'twp' })
  return text.replace(/\P{ASCII}+/gu, (run) => converter(run))
}

const notice = (from) => `Generated from ${from} by tools/zh-tw.mjs; do not edit.`

/** The zh-TW form of a zh .ts dictionary: string values converted, keys kept */
export function convertModule(source, path = 'zh.ts') {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true)
  /** @type {[number, number, string][]} */
  const edits = []
  /** @type {import('typescript').VariableDeclaration | undefined} */
  let zhDeclaration
  /** the dictionary key whose value holds `node` */
  const keyOf = (node) => {
    for (let at = node.parent; at; at = at.parent)
      if (ts.isPropertyAssignment(at))
        return /** @type {{ text?: string }} */ (at.name).text ?? at.name.getText(file)
    return ''
  }
  const isKey = (node) =>
    (ts.isPropertyAssignment(node.parent) && node.parent.name === node) ||
    ts.isImportDeclaration(node.parent) ||
    ts.isExportDeclaration(node.parent) ||
    ts.isLiteralTypeNode(node.parent)
  const visit = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'zh' &&
      ts.isVariableStatement(node.parent.parent)
    )
      zhDeclaration = node
    if (
      (ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) ||
        ts.isTemplateTail(node)) &&
      !isKey(node)
    ) {
      const start = node.getStart(file)
      const text = source.slice(start, node.getEnd())
      const converted = toTraditional(text, path, keyOf(node))
      if (converted !== text) edits.push([start, node.getEnd(), converted])
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  if (zhDeclaration) {
    // `export const zh = {…}` shards export `zhTW` checked against zh's keys
    const init = /** @type {import('typescript').Expression} */ (zhDeclaration.initializer)
    edits.push([init.getEnd(), init.getEnd(), ' satisfies Record<keyof typeof zh, string>'])
    edits.push([zhDeclaration.name.getStart(file), zhDeclaration.name.getEnd(), 'zhTW'])
  }
  let out = source
  for (const [start, end, text] of edits.sort((a, b) => b[0] - a[0] || b[1] - a[1]))
    out = out.slice(0, start) + text + out.slice(end)
  // the notice goes right after the license lines
  const header = /^(\/\/ SPDX-License-Identifier:[^\n]*\n(?:\/\/ Modified by GladOffice\.\n)?)/
  out = out.replace(header, `$1// ${notice('zh.ts')}\n`)
  // zh's own doc comment ("defines the key set") gives way to the import of zh
  if (zhDeclaration)
    out = out.replace(
      /(?:\/\*\*[^\n]*\*\/\n)?export const zhTW = /,
      "import type { zh } from './zh'\n\nexport const zhTW = ",
    )
  return out
}

/** The zh-TW form of a zh JSON dictionary: string values converted, keys kept */
export function convertJson(source, path = 'zh.json') {
  const walk = (value) =>
    typeof value === 'string'
      ? toTraditional(value, path)
      : Array.isArray(value)
        ? value.map(walk)
        : value && typeof value === 'object'
          ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v)]))
          : value
  return `${JSON.stringify(walk(JSON.parse(source)), null, 2)}\n`
}

/** The zh-TW form of a Markdown document */
export function convertMarkdown(source, from) {
  const header = /^(<!-- SPDX-License-Identifier:[^\n]*-->\n)/
  return toTraditional(source).replace(header, `$1<!-- ${notice(from)} -->\n`)
}

const targetOf = (source) => source.replace(/zh\.(ts|json)$/, 'zh-TW.$1')

/** [target path, generated text] for every generated file */
export function generated() {
  const present = [...OPTIONAL_UI_SOURCES, ...OPTIONAL_SOURCES].filter((source) =>
    existsSync(join(ROOT, source)),
  )
  const out = [...SOURCES, ...present].map((source) => {
    const text = readFileSync(join(ROOT, source), 'utf8')
    return [
      targetOf(source),
      source.endsWith('.json') ? convertJson(text, source) : convertModule(text, source),
    ]
  })
  for (const folder of SITE_PAGES_ZH) {
    const pages = join(ROOT, folder)
    if (!existsSync(pages)) continue
    for (const rel of readdirSync(pages, { recursive: true }).map(String).sort()) {
      if (!rel.endsWith('.json')) continue
      const source = `${folder}/${rel.split('\\').join('/')}`
      const text = readFileSync(join(ROOT, source), 'utf8')
      out.push([source.replace(`${folder}/`, `${folder}-TW/`), convertJson(text, source)])
    }
  }
  const [from, to] = README
  const name = from.split('/').pop()
  out.push([to, convertMarkdown(readFileSync(join(ROOT, from), 'utf8'), name)])
  return out
}

function main() {
  const check = process.argv.includes('--check')
  const stale = []
  for (const [target, text] of generated()) {
    const path = join(ROOT, target)
    if (existsSync(path) && readFileSync(path, 'utf8') === text) continue
    stale.push(target)
    // write only what changed, so Vite's watcher and HMR stay quiet otherwise
    if (!check) {
      mkdirSync(dirname(path), { recursive: true })
      writeFileUnshared(path, text)
    }
  }
  if (check && stale.length) {
    console.error(`zh-TW out of date (run node tools/zh-tw.mjs):\n  ${stale.join('\n  ')}`)
    process.exit(1)
  }
  if (!check && stale.length) console.log(`zh-TW: wrote ${stale.length} file(s)`)
}

if (relative(fileURLToPath(import.meta.url), process.argv[1] ?? '') === '') main()
