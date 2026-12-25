// SPDX-License-Identifier: Apache-2.0
// What an export says of the words search does not find (docs/spec/conversions.md, Export
// front door): it comes after the file and never holds it up.
import { afterEach, expect, it, vi } from 'vitest'
import { pictureNotice } from '../src/picture-notice'
import { absentFrom } from '../src/picture-sample'

vi.mock('@gladoffice/ui/open-errors', () => ({
  // a server that gives no answer for another language's file
  openErrorText: (lang: string, _key: string, { texts }: { texts: string }) =>
    lang === 'en' ? Promise.resolve(`Not found: ${texts}`) : new Promise(() => {}),
}))
afterEach(() => vi.useRealTimers())

it('a label inside another word is still missing', () => {
  expect(absentFrom(['IT', 'art', 'HR'], 'With charts (hr)')).toEqual(['IT', 'art'])
})

it('the notice comes in English when the words of the language do not come', async () => {
  vi.useFakeTimers()
  const told = pictureNotice('fr', ['North'])
  await vi.advanceTimersByTimeAsync(5000)
  expect(await told).toBe('Not found: "North"')
  expect(await pictureNotice('en', ['North'])).toBe('Not found: "North"')
  expect(await pictureNotice('en', [])).toBe('')
  expect(vi.getTimerCount()).toBe(0)
})

it('a text the PDF has in its text too is not absent, whatever its case and spaces', () => {
  const text = 'Region  north\nWest\nTotal sales 北京地区'
  expect(absentFrom(['North', 'Total  sales', '北京', 'South', 'South'], text)).toEqual([
    'South',
    'South',
  ])
})
