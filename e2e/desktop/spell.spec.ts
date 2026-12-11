// SPDX-License-Identifier: Apache-2.0
// Spelling in the documents editor (docs/spec/desktop-electron.md, Spelling in the documents
// editor): the page reaches the checker through the preload and the spell_* commands. On
// Linux no dictionary is hosted on our own site yet, so the checker has no language and
// accepts every word, and nothing is downloaded (no-third-party.spec.ts guards the requests).
import { expect, test } from '@playwright/test'
import { launchApp } from './electron'
import { homeReady, invoke } from './desktop-helpers'

test.skip(process.platform !== 'linux', 'Windows and macOS check with the system dictionaries')

test('spelling on Linux: the commands answer, no language is set and every word is accepted', async () => {
  const launched = await launchApp()
  try {
    const { page } = launched
    await homeReady(page)
    expect(await invoke(page, 'spell_languages')).toEqual({ ok: { active: [], available: [] } })
    expect(await invoke(page, 'spell_set_languages', { languages: ['en-US'] })).toEqual({
      ok: { active: [], available: [] },
    })
    const spelling = await page.evaluate(() =>
      (
        window as unknown as { gladofficeDesktop: { spelling(word: string): string[] | null } }
      ).gladofficeDesktop.spelling('teh'),
    )
    expect(spelling).toBeNull()
  } finally {
    await launched.close()
  }
})
