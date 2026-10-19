// SPDX-License-Identifier: Apache-2.0
// Traditional Chinese is generated from Simplified Chinese (docs/spec/i18n.md).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import ts from 'typescript'
import {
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
    const source = SOURCES.find((s) => s.replace(/\/zh\.(ts|json)$/, '/zh-TW.$1') === target)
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
})

test("overrides replace OpenCC's phrase", () => {
  assert.equal(toTraditional('“单元格”'), '「儲存格」')
  assert.equal(toTraditional('插入行'), '插入列')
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
    "// SPDX-License-Identifier: MIT\nexport default {\n  'Type “text”': '输入“文字”',\n  plain: '软件',\n}\n"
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
    'packages/ui/src/strings-file-menu.ts',
    'packages/ui/src/strings-image-viewer.ts',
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
