// SPDX-License-Identifier: Apache-2.0
// Names the app gives things (docs/spec/i18n.md, Dictionaries).
import { afterEach, expect, it } from 'vitest'
import { setLang, shownName } from './index'

afterEach(() => setLang('en'))

it('names the app gave show in the UI language; names a person or a file gave stay', async () => {
  await setLang('de')
  expect(shownName('Title Slide', true)).toBe('Titelfolie')
  expect(shownName('Quarterly results')).toBe('Quarterly results')
})
