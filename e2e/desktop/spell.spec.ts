// SPDX-License-Identifier: Apache-2.0
// Spelling in the documents editor (docs/spec/desktop-electron.md, Spelling in the documents
// editor): the page reaches the checker through the preload and the spell_* commands. On
// Linux the dictionaries come from our own font site only (no-third-party.spec.ts guards the
// requests); a test run does not wait for one, so it checks the commands, not the words.
import { expect, test } from '@playwright/test'
import { launchApp } from './electron'
import { homeReady, invoke } from './desktop-helpers'

test.skip(process.platform !== 'linux', 'Windows and macOS check with the system dictionaries')

test('spelling on Linux: the commands offer the hosted languages and set one', async () => {
  const launched = await launchApp()
  try {
    const { page } = launched
    await homeReady(page)
    const languages = (await invoke(page, 'spell_languages')) as {
      ok: { active: string[]; available: string[] }
    }
    expect(languages.ok.available).toContain('de-DE')
    expect(await invoke(page, 'spell_set_languages', { languages: ['de-DE'] })).toMatchObject({
      ok: { active: ['de-DE'] },
    })
  } finally {
    await launched.close()
  }
})
