// SPDX-License-Identifier: Apache-2.0
// A lazy dictionary's labels follow their language (docs/spec/i18n.md): English until the
// language's dictionary has arrived, and a failed fetch is no arrival.
import { flushSync } from 'svelte'
import { expect, it } from 'vitest'
import { reactiveStrings } from '../src/svelte/reactive-strings.svelte'

const en = { tip: 'Uses your AI provider' }
const fr = { tip: 'Utilise votre fournisseur d’IA' }

it('a dictionary that failed to load offline is fetched again on the next use', async () => {
  let online = false
  let fetches = 0
  const strings = reactiveStrings(en, {
    './locales/fr.ts': async () => {
      fetches++
      if (!online) throw new Error('Failed to fetch dynamically imported module')
      return { default: fr }
    },
  })
  expect(strings.text('fr', 'tip')).toBe(en.tip)
  await new Promise((resolve) => setTimeout(resolve, 0))
  flushSync()
  // English stays, but not as the French dictionary
  expect(strings.text('fr', 'tip')).toBe(en.tip)
  await new Promise((resolve) => setTimeout(resolve, 0))
  online = true
  strings.text('fr', 'tip')
  await new Promise((resolve) => setTimeout(resolve, 0))
  flushSync()
  expect(strings.text('fr', 'tip')).toBe(fr.tip)
  expect(fetches).toBe(3)
})

it('a language is fetched once while its fetch is in flight', async () => {
  let fetches = 0
  const strings = reactiveStrings(en, {
    './locales/fr.ts': async () => (fetches++, { default: fr }),
  })
  for (let i = 0; i < 5; i++) strings.text('fr', 'tip')
  await new Promise((resolve) => setTimeout(resolve, 0))
  flushSync()
  expect(strings.text('fr', 'tip')).toBe(fr.tip)
  expect(fetches).toBe(1)
})

it('stringsFor and text share one fetch of a language', async () => {
  let fetches = 0
  const strings = reactiveStrings(en, {
    './locales/fr.ts': async () => (fetches++, { default: fr }),
  })
  const awaited = strings.stringsFor('fr')
  strings.text('fr', 'tip')
  expect(await awaited).toBe(fr)
  flushSync()
  expect(strings.text('fr', 'tip')).toBe(fr.tip)
  expect(fetches).toBe(1)
})
