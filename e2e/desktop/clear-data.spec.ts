// SPDX-License-Identifier: Apache-2.0
// Clear all data (docs/spec/desktop.md, Storage)
import { expect, test } from '@playwright/test'
import { launchApp } from './electron'
import { homeReady, invoke } from './desktop-helpers'

test('Clear all data forgets the words added to the dictionary', async () => {
  const launched = await launchApp()
  const words = () =>
    launched.app.evaluate(({ session }) =>
      session.defaultSession.listWordsInSpellCheckerDictionary(),
    )
  try {
    const { page } = launched
    await homeReady(page)
    await invoke(page, 'spell_add_word', { word: 'Smithvjones' })
    await expect.poll(words).toContain('Smithvjones')
    expect(await invoke(page, 'clear_app_data')).toEqual({ ok: null })
    expect(await words()).toEqual([])
  } finally {
    await launched.close()
  }
})
