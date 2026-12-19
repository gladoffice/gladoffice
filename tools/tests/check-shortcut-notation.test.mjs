// SPDX-License-Identifier: Apache-2.0
// Shortcut display (docs/spec/quality.md): the scan of UI code and English strings.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { scanned, shortcutProblem } from '../check-shortcut-notation.mjs'

const script = fileURLToPath(new URL('../check-shortcut-notation.mjs', import.meta.url))

test('the shortcut scan reports Windows chords, Cmd and glyphs out of order', () => {
  for (const line of [
    "title={t('Duplicate (Ctrl+D)')}",
    "  'shortcuts.keys.zoom': 'Ctrl/Cmd + wheel',",
    "  hint: 'Shift-click turns it off, Alt-click shows it alone',",
    "  keys: ['⌘⌥0'],",
    "  ['⌘⇧Z', 'Redo'],",
    "  hint: '⌘+Click to follow heading',",
  ])
    assert.ok(shortcutProblem(line), line)
  for (const line of [
    "title={t('Duplicate (⌘D)')}",
    "  keys: ['⌃⌥⇧⌘K', '⌥-drag', '⇧F5 / ⌘↩'],",
    "  'Mod-Shift-Enter': () => insertColumnBreak(this.editor),",
    "  { key: 'Mod-Shift-z', preventDefault: true, run: redo },",
    '  // Ctrl+Z undoes (a comment)',
    "  shift_jis: 'Shift-JIS',",
    "  text: 'Shift the view, then press ⌘+ to zoom in'",
  ])
    assert.equal(shortcutProblem(line), null, line)
})

test('the shortcut scan reads UI code and English dictionaries only', () => {
  assert.ok(scanned('packages/artboard/src/i18n/en.ts'))
  assert.ok(scanned('apps/pdf/src/locales/en.ts'))
  assert.ok(scanned('apps/svg/src/components/MenuBar/MenuBar.svelte'))
  assert.ok(!scanned('packages/artboard/src/i18n/locales/de.ts'))
  assert.ok(!scanned('packages/ai-web/src/agent-panel-locales/fr.ts'))
  assert.ok(!scanned('apps/pdf/src/locales/ja.ts'))
  assert.ok(!scanned('packages/artboard/src/components/shortcuts.test.ts'))
  assert.ok(!scanned('packages/cli/src/cli.ts'))
  assert.ok(!scanned('packages/pptx-engine/src/animation.ts'))
})

test('UI code and English strings write shortcuts in Mac notation', () => {
  const run = spawnSync(process.execPath, [script], { encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr)
})
