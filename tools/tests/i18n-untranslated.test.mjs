// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import {
  leftInEnglish,
  newFileText,
  placeholders,
  scan,
  untranslatedHelpPages,
} from '../i18n-untranslated.mjs'

test('a |context key counts as left in English when its value is the words before the |', () => {
  // the artboard's natural keys: the English value is the key itself, `|context` included
  assert.equal(
    leftInEnglish(
      'Slight depth|canvas fly-through',
      'Slight depth|canvas fly-through',
      'Slight depth',
    ),
    true,
  )
  assert.equal(
    leftInEnglish(
      'Slight depth|canvas fly-through',
      'Slight depth|canvas fly-through',
      'Profondeur légère',
    ),
    false,
  )
  assert.equal(leftInEnglish('Bold|icon weight', 'Bold|icon weight', 'Bold|icon weight'), true)
  // a plain key, a value that only has placeholders and a value that differs stay as before
  assert.equal(leftInEnglish('appOk', 'OK', 'OK'), true)
  assert.equal(leftInEnglish('appOk', 'OK', 'D’accord'), false)
  assert.equal(leftInEnglish('range', '{from} – {to}', '{from} – {to}'), false)
})

test('placeholders reads {name} and i18next {{name}}', () => {
  assert.deepEqual(placeholders('{n} of {total}, {{size}} MB'), ['n', 'size', 'total'])
  assert.deepEqual(placeholders('no placeholders'), [])
  // a plural is its argument, whatever its cases say (one word or several)
  assert.deepEqual(placeholders('Every {n, plural, one {week} other {# weeks}}'), ['n'])
  assert.deepEqual(placeholders('{rule}, {n, plural, =1 {sekali} other {# kali}}'), ['n', 'rule'])
})

test('every dictionary has every English key with the same placeholders', () => {
  assert.deepEqual(scan().problems, [])
})

test('a missing language file is a problem, except where a language may lack one', () => {
  const { problems, untranslated } = scan(
    (file) =>
      existsSync(new URL(`../../${file}`, import.meta.url)) && !/[-/]de\.(?:ts|json)$/.test(file),
  )
  assert.ok(problems.includes('apps/web/src/i18n/de.ts: the file is missing'), problems.join('\n'))
  assert.ok(untranslated.some(({ lang, set }) => lang === 'de' && set.newFile))
})

test('a new language file quotes the keys that are no identifiers', () => {
  const english = new Map([
    ['name', { value: 'Name' }],
    ['step export', { value: 'Convert to' }],
  ])
  assert.equal(
    newFileText({ newFile: { head: 'export default ', tail: '' } }, english),
    "export default {\n  name: 'Name',\n  'step export': 'Convert to',\n}",
  )
})

test('the untranslated listing names every English Help page without a translation', () => {
  const root = mkdtempSync(join(tmpdir(), 'help-pages-'))
  const content = join(root, 'apps/styles-site/src/help/content')
  for (const file of [
    'en/pages.json',
    'en/guides/ai.json',
    'en/apps/doc.json',
    'de/pages.json',
    'de/apps/doc.json',
  ]) {
    mkdirSync(dirname(join(content, file)), { recursive: true })
    writeFileSync(join(content, file), '{}')
  }
  const pages = untranslatedHelpPages(root)
  const de = pages.filter((p) => p.lang === 'de')
  // the guide German lacks, never the index pages or a page it has
  assert.deepEqual(de, [
    {
      lang: 'de',
      file: 'apps/styles-site/src/help/content/de/guides/ai.json',
      en: 'apps/styles-site/src/help/content/en/guides/ai.json',
    },
  ])
  // a language with no files lacks both pages
  assert.equal(pages.filter((p) => p.lang === 'fr').length, 2)
  rmSync(root, { recursive: true, force: true })
})
