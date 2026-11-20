// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Keyboard shortcuts list's footer (docs/spec/editors.md, Keyboard shortcuts button) names
// the Mac keys themselves: on Windows and Linux the shortcut rewrite must not turn its ⌘ and ⌥
// into Ctrl and Alt ("use Ctrl for Ctrl"), in any interface language.
import { LANGS } from '@gladoffice/i18n'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it } from 'vitest'
import { setLang } from '../../i18n'
import { ui } from '../uiState.svelte'
import ShortcutsDialog from './ShortcutsDialog.svelte'

const KEY = 'On a Mac, use ⌘ for Ctrl and ⌥ for Alt.'
const dicts = import.meta.glob<{ default: Record<string, string> }>('../../i18n/locales/*.ts', {
  eager: true,
})

afterEach(async () => {
  ui.dialog = null
  document.body.replaceChildren()
  await setLang('en')
})

it.each(LANGS)('the footer keeps the Mac symbols ⌘ and ⌥ off a Mac (%s)', async (lang) => {
  await setLang(lang)
  ui.dialog = 'shortcuts'
  const app = mount(ShortcutsDialog, { target: document.body })
  flushSync()
  const notes = [...document.querySelectorAll('.shortcuts-note')].map((p) => p.textContent!.trim())
  unmount(app)
  const expected = lang === 'en' ? KEY : dicts[`../../i18n/locales/${lang}.ts`]!.default[KEY]!
  expect(notes).toEqual([expected])
  expect(expected).toContain('⌘')
  expect(expected).toContain('⌥')
})
