// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import { currentLang } from '../../src/i18n/runtime.svelte'
import { LANGUAGE_KEY } from '../../src/language'
import { changeLanguage } from '../../src/lib/language-switch'

const german = vi.hoisted(() => {
  let arrive = () => {}
  return { arrived: new Promise<void>((resolve) => (arrive = resolve)), arrive: () => arrive() }
})
vi.mock('../../src/i18n/de.ts', async () => {
  await german.arrived
  return { default: {} }
})

it('the language chosen last wins when an earlier one arrives later', async () => {
  const first = changeLanguage('de')
  await changeLanguage('fr')
  german.arrive()
  await first
  expect(currentLang()).toBe('fr')
  expect(localStorage.getItem(LANGUAGE_KEY)).toBe('fr')
})
