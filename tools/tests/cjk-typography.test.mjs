// SPDX-License-Identifier: Apache-2.0
// Chinese and Japanese typography (docs/spec/i18n.md).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cjkSpacing, dictionaries, fixSource, zhQuotes } from '../cjk-typography.mjs'

const root = join(import.meta.dirname, '..', '..')

test('no space between CJK and Latin, digits or placeholders', () => {
  assert.equal(cjkSpacing('共 {count} 页'), '共{count}页')
  assert.equal(cjkSpacing('使用 GladOffice 设计'), '使用GladOffice设计')
  assert.equal(cjkSpacing('PowerPoint 演示文稿 (.pptx)'), 'PowerPoint演示文稿(.pptx)')
  assert.equal(cjkSpacing('按 Ctrl + S 保存'), '按Ctrl + S保存')
  assert.equal(cjkSpacing('2026 年 10 月'), '2026年10月')
  assert.equal(cjkSpacing('テンプレート {n} 件'), 'テンプレート{n}件')
  // Latin text alone keeps its spaces
  assert.equal(cjkSpacing('Save as PDF'), 'Save as PDF')
})

test('a space after a half-width comma, semicolon or colon and around a spaced slash stays', () => {
  assert.equal(
    cjkSpacing('The University Society 1918, 原資料 IMSLP00581'),
    'The University Society 1918, 原資料IMSLP00581',
  )
  assert.equal(cjkSpacing('版号 14300，1900 / 版权年份 1899'), '版号14300，1900 / 版权年份1899')
  assert.equal(cjkSpacing('A; 第二'), 'A; 第二')
  assert.equal(cjkSpacing('Note: 注意'), 'Note: 注意')
  assert.equal(cjkSpacing('乐谱 / PDF'), '乐谱 / PDF')
  // a slash without a space on its other side is not spaced punctuation
  assert.equal(cjkSpacing('A/B 文字'), 'A/B文字')
  assert.equal(cjkSpacing('文字 /B'), '文字/B')
})

test('Simplified Chinese quotes with “” and ‘’', () => {
  assert.equal(zhQuotes('点击「保存」'), '点击“保存”')
  assert.equal(zhQuotes('『内』'), '‘内’')
  assert.equal(zhQuotes('打开 "{name}" 失败'), '打开 “{name}” 失败')
  assert.equal(zhQuotes('"Save"'), '"Save"')
})

test('only string values with CJK change; keys and Latin values stay', () => {
  const ts = `export default {\n  'Open {name}': '打开 {name}',\n  Save: 'Save',\n}\n`
  assert.equal(
    fixSource(ts, 'x/zh.ts'),
    `export default {\n  'Open {name}': '打开{name}',\n  Save: 'Save',\n}\n`,
  )
  const json = `{"a": "共 {n} 项 \\"x\\"", "b": "Open"}`
  assert.equal(fixSource(json, 'x/zh.json'), `{"a": "共{n}项“x”", "b": "Open"}`)
  // Japanese keeps its corner quotes
  assert.equal(fixSource(`'「保存」 PDF'`, 'x/ja.ts'), `'「保存」PDF'`)
})

test('the zh and ja dictionaries put no space between CJK and Latin, and zh quotes with “”', () => {
  const off = dictionaries(root).filter((file) => {
    const source = readFileSync(join(root, file), 'utf8')
    return fixSource(source, file) !== source
  })
  assert.deepEqual(off, [], 'run node tools/cjk-typography.mjs --write')
})

test('the space after a list marker stays', () => {
  assert.equal(cjkSpacing('- 先确定方向\n- 再写页面'), '- 先确定方向\n- 再写页面')
  assert.equal(cjkSpacing('* 作品\n1. 作品'), '* 作品\n1. 作品')
  // in a JSON source the line break is the two characters \\n
  assert.equal(cjkSpacing('- 先确定\\n- 再写'), '- 先确定\\n- 再写')
  // a dash inside a line is still spaced as before
  assert.equal(cjkSpacing('使用 - 作品'), '使用-作品')
})
