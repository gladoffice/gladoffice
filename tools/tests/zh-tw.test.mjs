// SPDX-License-Identifier: Apache-2.0
// Traditional Chinese is generated from Simplified Chinese (docs/spec/i18n.md).
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import ts from 'typescript'
import {
  DOCS_ZH,
  HELP_ZH,
  OPTIONAL_SOURCES,
  OPTIONAL_UI_SOURCES,
  OVERRIDES,
  README,
  ROOT,
  SOURCES,
  convertJson,
  convertModule,
  generated,
  s2twp,
  toTraditional,
} from '../zh-tw.mjs'

const ascii = (text) => text.replace(/\P{ASCII}/gu, '')

/** every string value of a .ts or .json dictionary, by key path */
function strings(path, text) {
  const out = {}
  if (path.endsWith('.json')) {
    const walk = (value, at) => {
      if (typeof value === 'string') out[at] = value
      else for (const [k, v] of Object.entries(value)) walk(v, `${at}.${k}`)
    }
    walk(JSON.parse(text), '')
    return out
  }
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true)
  const visit = (node, at) => {
    if (ts.isPropertyAssignment(node)) {
      const key = `${at}.${node.name.text ?? node.name.getText(file)}`
      if (ts.isStringLiteralLike(node.initializer)) out[key] = node.initializer.text
      else ts.forEachChild(node.initializer, (child) => visit(child, key))
    } else ts.forEachChild(node, (child) => visit(child, at))
  }
  visit(file, '')
  return out
}

test('placeholders, markup, URLs and shortcuts survive conversion', () => {
  const zh = '打开 {name}（{{count}} 个文件）<b>软件</b> https://example.com/a?b=1 ⌘⇧Z Ctrl+Shift+S'
  const tw = toTraditional(zh)
  assert.equal(
    tw,
    '開啟 {name}（{{count}} 個檔案）<b>軟體</b> https://example.com/a?b=1 ⌘⇧Z Ctrl+Shift+S',
  )
  assert.equal(ascii(tw), ascii(zh))
  // the same holds for every string of every generated dictionary
  for (const [target, text] of generated()) {
    if (target.endsWith('.md')) continue
    const pages = [HELP_ZH, DOCS_ZH].find((folder) => target.startsWith(`${folder}-TW/`))
    const source = pages
      ? target.replace(`${pages}-TW/`, `${pages}/`)
      : [...SOURCES, ...OPTIONAL_UI_SOURCES, ...OPTIONAL_SOURCES].find(
          (s) => s.replace(/zh\.(ts|json)$/, 'zh-TW.$1') === target,
        )
    const zh = strings(source, readFileSync(join(ROOT, source), 'utf8'))
    const tw = strings(target, text)
    assert.deepEqual(Object.keys(tw), Object.keys(zh), target)
    for (const key of Object.keys(zh))
      assert.equal(ascii(tw[key]), ascii(zh[key]), `${target} ${key}`)
  }
})

test('s2twp converts vocabulary', () => {
  assert.equal(s2twp('软件'), '軟體')
  assert.equal(s2twp('文件'), '檔案')
  assert.equal(s2twp('网络'), '網路')
  assert.equal(s2twp('保存'), '儲存')
  assert.equal(s2twp('默认设置'), '預設設定')
  assert.equal(s2twp('演示文稿'), '簡報')
})

test("overrides replace OpenCC's phrase", () => {
  assert.equal(toTraditional('“单元格”'), '「儲存格」')
  assert.equal(toTraditional('插入行'), '插入列')
  assert.equal(toTraditional('未获准读取文件'), '未獲准讀取檔案')
  assert.equal(toTraditional('插入列'), '插入欄')
  // all at once: one override's output is never rewritten by another
  assert.equal(toTraditional('行和列'), '列和欄')
  assert.equal(toTraditional('调整列表缩进'), '調整清單縮排')
  // limited to some files: row height in Sheets, line height in the artboard
  assert.equal(toTraditional('行高', 'apps/sheets/src/renderer/i18n/app/zh.ts'), '列高')
  assert.equal(toTraditional('行高', 'packages/artboard/src/i18n/locales/zh.ts'), '行高')
  // template text is content: an app and a combination, not Apply and Group
  const template = 'packages/templates/translations/zh'
  assert.equal(toTraditional('应用', 'packages/artboard/src/i18n/locales/zh.ts'), '套用')
  assert.equal(toTraditional('筹备应用与组合', template), '籌備應用與組合')
  assert.equal(toTraditional('“应用程序”', template), '「應用程式」')
  for (const library of ['apps/svg/library', 'packages/music-library'])
    assert.equal(
      toTraditional('应用界面、应用程序与应用宣传', `${library}/translations/zh.json`),
      '應用程式介面、應用程式與應用程式宣傳',
    )
  for (const [zh, tw] of [
    ['连接两个应用窗口的插头', '連線兩個應用程式視窗的插頭'],
    ['所有应用', '所有應用程式'],
    ['应用启动器', '應用程式啟動器'],
  ])
    assert.equal(toTraditional(zh, 'apps/svg/library/translations/zh.json'), tw)
  // OpenCC phrase pitfalls in the interface: an app read as Apply, system read as relation, and
  // computing senses the text does not mean
  const ui = 'packages/ai-web/src/locales/zh.ts'
  assert.equal(toTraditional('设计、网站和应用', ui), '設計、網站和應用程式')
  assert.equal(toTraditional('适用于你系统的命令', ui), '適用於你系統的命令')
  assert.equal(toTraditional('更改图表类型', ui), '變更圖表類型')
  assert.equal(
    toTraditional('浏览器扩展；自动扩展；扩展名', ui),
    '瀏覽器擴充功能；自動擴展；副檔名',
  )
  assert.equal(toTraditional('循环播放', ui), '循環播放')
  assert.equal(toTraditional('另存为新PDF', ui), '另存為新PDF')
  assert.equal(toTraditional('切换域代码', ui), '切換功能變數代碼')
  assert.equal(toTraditional('数字签名', ui), '數位簽章')
  // sentences of the dictionaries where the word means the app
  for (const text of [
    '可能在其他应用中修改过',
    '由哪个应用创建',
    '应用和编辑器',
    '应用的离线文件',
    '在应用窗口中',
    '系统的“应用”设置',
    '应用才会联系',
    '允许第三方应用',
    '播放器和应用可能无法播放',
    '应用放置按钮',
    '应用会向此电脑',
  ])
    assert.match(toTraditional(text, ui), /應用程式/, text)
  // every override changes what OpenCC alone would write, shields a phrase from
  // another override that it contains or overlaps (save picture as from save as), or
  // restores OpenCC's word in some files; otherwise it is dead weight
  const overlaps = (a, b) => [...a].some((_, i) => i > 0 && b.startsWith(a.slice(i)))
  for (const [from, to, only] of OVERRIDES) {
    const shields = OVERRIDES.some(
      ([other]) => other !== from && (from.includes(other) || overlaps(from, other)),
    )
    const restores = !!only && OVERRIDES.some(([other, word]) => other === from && word !== to)
    assert.ok(s2twp(from) !== to || shields || restores, from)
  }
})

test('keys are never converted', () => {
  const zh =
    "// SPDX-License-Identifier: Apache-2.0\nexport default {\n  'Type “text”': '输入“文字”',\n  plain: '软件',\n}\n"
  const tw = convertModule(zh)
  assert.match(tw, /'Type “text”': '輸入「文字」'/)
  assert.match(tw, /plain: '軟體'/)
  assert.equal(convertJson('{"文件": {"a": "文件"}}'), '{\n  "文件": {\n    "a": "檔案"\n  }\n}\n')
})

test('a zh shard becomes a zhTW shard checked against its keys', () => {
  const zh = [
    '// SPDX-License-Identifier: Apache-2.0',
    '// Modified by GladOffice.',
    '/** app strings, zh: defines the key set every other locale shard must match. */',
    'export const zh = {',
    "  appSave: '保存',",
    '}',
    '',
  ].join('\n')
  assert.equal(
    convertModule(zh),
    [
      '// SPDX-License-Identifier: Apache-2.0',
      '// Modified by GladOffice.',
      '// Generated from zh.ts by tools/zh-tw.mjs; do not edit.',
      "import type { zh } from './zh'",
      '',
      'export const zhTW = {',
      "  appSave: '儲存',",
      '} satisfies Record<keyof typeof zh, string>',
      '',
    ].join('\n'),
  )
})

test('generation is deterministic', () => {
  assert.deepEqual(generated(), generated())
})

test('README.zh-TW.md is up to date', () => {
  const readme = generated().find(([target]) => target === README[1])[1]
  assert.equal(readFileSync(join(ROOT, README[1]), 'utf8'), readme, 'run node tools/zh-tw.mjs')
})

test('inline zh-TW labels match the generator', () => {
  for (const file of [
    'packages/ui/src/strings-image-viewer.ts',
    'packages/ui/src/strings-colours.ts',
    'packages/ui/src/strings-color-picker.ts',
  ]) {
    const text = readFileSync(join(ROOT, file), 'utf8')
    const all = strings(file, text)
    const zh = Object.entries(all).filter(([key]) => /\.zh(\.|$)/.test(key))
    assert.ok(zh.length > 0, file)
    for (const [key, value] of zh)
      assert.equal(
        all[key.replace(/\.zh(\.|$)/, '.zh-TW$1')],
        toTraditional(value, file),
        `${file} ${key}`,
      )
  }
})

/** the zh and zh-TW columns of the glossary's Chinese terms table (docs/spec/i18n.md) */
function glossary() {
  const spec = readFileSync(join(ROOT, 'docs/spec/i18n.md'), 'utf8')
  const table = spec.split('### Chinese terms')[1].split('\n## ')[0]
  return table
    .split('\n')
    .filter((line) => line.startsWith('|') && !/^\|\s*(English|-)/.test(line))
    .map((line) => line.split('|').map((cell) => cell.trim()))
    .map(([, english, zh, tw]) => ({ english, zh: zh.replace(/\s*\(not .*\)$/, ''), tw }))
}

test("the glossary's Taiwan terms come out of the generator", () => {
  const terms = glossary()
  assert.ok(terms.length >= 15)
  const web = 'apps/web/src/i18n/zh.ts'
  for (const { english, zh, tw } of terms) assert.equal(toTraditional(zh, web), tw, english)
  for (const source of SOURCES) {
    const text = readFileSync(join(ROOT, source), 'utf8')
    for (const [key, value] of Object.entries(strings(source, text))) {
      for (const retired of ['手机应用', '跟踪'])
        assert.ok(!value.includes(retired), `${source} ${key} ${retired}`)
    }
  }
})

test("a presentation and a slide get Taiwan's two words", () => {
  const artboard = 'packages/artboard/src/i18n/locales/zh.ts'
  assert.equal(toTraditional('新建幻灯片', artboard), '新增投影片')
  assert.equal(toTraditional('{size}演示文稿', artboard), '{size}簡報')
  assert.equal(toTraditional('打开演示文稿，编辑幻灯片'), '開啟簡報，編輯投影片')
  const targets = new Map(generated())
  const tw = (source) => {
    const target = source.replace(/\/zh\.ts$/, '/zh-TW.ts')
    return strings(target, targets.get(target))
  }
  const webSource = 'apps/web/src/i18n/zh.ts'
  const zh = strings(webSource, readFileSync(join(ROOT, webSource), 'utf8'))
  assert.equal(zh['.label_slides'], '演示文稿')
  assert.equal(zh['.action_slides'], '新建演示文稿')
  assert.equal(zh['.description_slides'], '幻灯片、模板和动画，兼容PowerPoint')
  const web = tw(webSource)
  assert.equal(web['.label_slides'], '簡報')
  assert.equal(web['.action_slides'], '新增簡報')
  assert.equal(web['.untitled_slides'], '未命名簡報')
  assert.equal(web['.description_slides'], '投影片、範本和動畫，相容PowerPoint')
  assert.equal(web['.convertMapCat_presentation'], '簡報')
  assert.match(web['.importSlides'], /投影片/)
  const board = tw(artboard)
  assert.equal(board['.Presentation'], '簡報')
  assert.equal(board['.Slides'], '投影片')
  assert.equal(board['.Mobile App'], '手機App')
  assert.equal(board['.Newsletter'], '電子報')
})

test('interface words leave template text alone', () => {
  const template = 'packages/templates/translations/zh'
  const web = 'apps/web/src/i18n/zh.ts'
  for (const [zh, tw] of [
    ['高级', '進階'],
    ['简报', '電子報'],
    ['帖子', '貼文'],
    ['跟踪', '追蹤'],
  ]) {
    assert.equal(toTraditional(zh, web), tw, zh)
    assert.equal(toTraditional(zh, template), s2twp(zh), zh)
    assert.equal(toTraditional(zh), s2twp(zh), zh)
  }
})

test("city names get Taiwan's names, other dictionaries keep OpenCC's", () => {
  const cities = 'packages/artboard/src/fly-through/space/city-names/zh.ts'
  const board = 'packages/artboard/src/i18n/locales/zh.ts'
  for (const [zh, tw] of [
    ['悉尼', '雪梨'],
    ['内罗毕', '奈洛比'],
    ['贝尔格莱德', '貝爾格勒'],
    ['伊斯坦布尔', '伊斯坦堡'],
  ]) {
    assert.equal(toTraditional(zh, cities), tw, zh)
    assert.equal(toTraditional(zh, board), s2twp(zh), zh)
  }
})

test("the globe's place names get Taiwan's names too", () => {
  const places = 'packages/artboard/src/fly-through/space/place-names/zh.ts'
  for (const [zh, tw] of [
    ['澳大利亚', '澳洲'],
    ['中国大陆', '中國大陸'],
    ['澳门', '澳門'],
  ])
    assert.equal(toTraditional(zh, places), tw, zh)
})

test('the template category Menu is a restaurant menu in Taiwan, other menus stay program menus', () => {
  const board = 'packages/artboard/src/i18n/locales/zh.ts'
  assert.equal(toTraditional('菜单', board, 'Menu'), '菜單')
  assert.equal(toTraditional('菜单', board, 'Menu|site navigation'), s2twp('菜单'))
  assert.equal(toTraditional('菜单', board), s2twp('菜单'))
})

test('a key value fix also applies inside a dictionary file', () => {
  const out = convertModule(
    "export const zh = {\n  Menu: '菜单',\n  Open: '菜单',\n}\n",
    'packages/artboard/src/i18n/locales/zh.ts',
  )
  assert.match(out, /Menu: '菜單'/)
  assert.match(out, /Open: '選單'/)
})

test('zh-TW prompt strings are generated and up to date', () => {
  const source = 'packages/stylepick/src/prompt/strings-zh.ts'
  const target = 'packages/stylepick/src/prompt/strings-zh-TW.ts'
  assert.ok(SOURCES.includes(source))
  const entry = generated().find(([path]) => path === target)
  assert.ok(entry)
  assert.equal(readFileSync(join(ROOT, target), 'utf8'), entry[1], 'run node tools/zh-tw.mjs')
  assert.match(entry[1], /export const PROMPT_ZH:/)
  assert.match(entry[1], /deck: '簡報'/)
  assert.doesNotMatch(entry[1], /演示文稿/)
  assert.ok(readFileSync(join(ROOT, '.gitignore'), 'utf8').includes(`/${target}`))
})

test('the viewers and Audio get zh-TW once their zh dictionary is there, git-ignored', () => {
  const ignore = readFileSync(join(ROOT, '.gitignore'), 'utf8')
  const targets = new Set(generated().map(([path]) => path))
  for (const source of OPTIONAL_UI_SOURCES) {
    const target = source.replace(/zh\.ts$/, 'zh-TW.ts')
    assert.ok(existsSync(join(ROOT, source.replace(/zh\.ts$/, 'en.ts'))), source)
    assert.equal(targets.has(target), existsSync(join(ROOT, source)), target)
    assert.ok(ignore.includes(`/${target}`), target)
  }
  // the interface word fixes apply to them
  assert.equal(toTraditional('高级', OPTIONAL_UI_SOURCES[0]), '進階')
})

test('the zh-TW design guide is generated from zh once translated, and git-ignored', () => {
  const source = 'apps/styles-site/src/guides/zh.json'
  const target = 'apps/styles-site/src/guides/zh-TW.json'
  assert.ok(OPTIONAL_SOURCES.includes(source))
  assert.equal(
    generated().some(([path]) => path === target),
    existsSync(join(ROOT, source)),
  )
  assert.ok(readFileSync(join(ROOT, '.gitignore'), 'utf8').includes(`/${target}`))
  // the source hashes stay as they are; the texts are converted
  const out = JSON.parse(
    convertJson(JSON.stringify({ source: { guide: 'ab12cd34' }, guide: '设计指南' }), source),
  )
  assert.deepEqual(out, { source: { guide: 'ab12cd34' }, guide: '設計指南' })
})

test('prompt functions and template literals keep code and use Taiwan terms', () => {
  const source = 'packages/stylepick/src/prompt/strings-zh.ts'
  const text = [
    "import type { PromptStrings } from './style-prompt'",
    'export const PROMPT_ZH = {',
    '  forUser: (name) => `用${name}风格制作网页与应用、社交帖子和幻灯片。`,',
    "  lineDetail: (line) => { const key = 'dbl'; return `${line.px}像素双线`; },",
    "  shapes: '形状和图片框',",
    "  type: '字体',",
    "  composition: '布局',",
    '}',
  ].join('\n')
  const converted = convertModule(text, source)
  assert.match(converted, /`用\$\{name\}風格製作網頁與應用程式、社群貼文和投影片。`/)
  assert.match(converted, /const key = 'dbl'; return `\$\{line.px\}像素雙線`/)
  assert.match(converted, /shapes: '圖案和圖片框'/)
  assert.match(converted, /type: '字型'/)
  assert.match(converted, /composition: '版面配置'/)
  assert.equal(ascii(converted), ascii(text))
})

test('the model library names get zh-TW once translated, git-ignored, without interface word fixes', () => {
  const source = 'packages/model-library/translations/zh.json'
  const target = 'packages/model-library/translations/zh-TW.json'
  assert.ok(OPTIONAL_SOURCES.includes(source))
  assert.equal(
    generated().some(([path]) => path === target),
    existsSync(join(ROOT, source)),
  )
  assert.ok(readFileSync(join(ROOT, '.gitignore'), 'utf8').includes(`/${target}`))
  const out = JSON.parse(
    convertJson(
      JSON.stringify({
        names: { 'kenney-x': '台灯' },
        source: { 'kenney-x': 'ab12cd34ef56' },
        tags: { advanced: '高级' },
      }),
      source,
    ),
  )
  assert.deepEqual(out.names, { 'kenney-x': '檯燈' })
  assert.deepEqual(out.source, { 'kenney-x': 'ab12cd34ef56' })
  // names and search words keep OpenCC's word, not the interface's
  assert.notEqual(out.tags.advanced, toTraditional('高级', 'apps/web/src/i18n/zh.ts'))
})

test('the SVG samples names get zh-TW once translated, git-ignored', () => {
  const source = 'apps/svg/samples/translations/zh.json'
  const target = 'apps/svg/samples/translations/zh-TW.json'
  assert.ok(OPTIONAL_SOURCES.includes(source))
  assert.equal(
    generated().some(([path]) => path === target),
    existsSync(join(ROOT, source)),
  )
  assert.ok(readFileSync(join(ROOT, '.gitignore'), 'utf8').includes(`/${target}`))
})

test('the SVG library names get zh-TW once translated, git-ignored', () => {
  const source = 'apps/svg/library/translations/zh.json'
  const target = 'apps/svg/library/translations/zh-TW.json'
  assert.ok(OPTIONAL_SOURCES.includes(source))
  assert.equal(
    generated().some(([path]) => path === target),
    existsSync(join(ROOT, source)),
  )
  // the whole library folder is a pack outside git, its zh-TW with it
  assert.ok(readFileSync(join(ROOT, '.gitignore'), 'utf8').includes('\n/apps/svg/library/\n'))
})

test('the Help pages get zh-TW from zh, git-ignored, with the app word kept as an app', () => {
  assert.equal(HELP_ZH, 'apps/styles-site/src/help/content/zh')
  // the developer docs' delivered pages too (docs-site.md, Languages)
  assert.equal(DOCS_ZH, 'apps/styles-site/src/docs/content/zh')
  for (const folder of [HELP_ZH, DOCS_ZH])
    assert.ok(readFileSync(join(ROOT, '.gitignore'), 'utf8').includes(`/${folder}-TW/`), folder)
  const page = `${HELP_ZH}/apps/pdf.json`
  const targets = generated().map(([path]) => path)
  assert.equal(targets.includes(`${HELP_ZH}-TW/apps/pdf.json`), existsSync(join(ROOT, page)))
  const out = JSON.parse(
    convertJson(
      JSON.stringify({
        app: 'pdf',
        related: ['apps/doc'],
        lead: '在[演示文稿应用](apps/slides)中选择高级，再应用滤镜。',
      }),
      page,
    ),
  )
  assert.equal(out.app, 'pdf')
  assert.deepEqual(out.related, ['apps/doc'])
  // the interface word fixes apply; the app is an app and the Slides app is the presentation's
  assert.equal(out.lead, '在[簡報應用](apps/slides)中選擇進階，再應用濾鏡。')
  // the site's own words are an interface dictionary that names apps the same way
  const strings = 'apps/styles-site/src/help/i18n/zh.ts'
  assert.ok(OPTIONAL_UI_SOURCES.includes(strings))
  assert.equal(toTraditional('所有应用，选择高级', strings), '所有應用，選擇進階')
})

test("the command search's alias files get zh-TW from zh, git-ignored", () => {
  const ignore = readFileSync(join(ROOT, '.gitignore'), 'utf8')
  const targets = new Set(generated().map(([path]) => path))
  for (const editor of [
    'artboard',
    'audio',
    'code',
    'docs',
    'image',
    'music',
    'pdf',
    'sheets',
    'svg',
  ]) {
    const source = `packages/ui/src/command-search/aliases/${editor}/zh.ts`
    const target = source.replace(/zh\.ts$/, 'zh-TW.ts')
    assert.ok(SOURCES.includes(source), source)
    assert.ok(targets.has(target), target)
    assert.ok(ignore.includes(`/${target}`), target)
  }
})
