// SPDX-License-Identifier: Apache-2.0
// The shell's chart film for Sheets (docs/spec/data-film.md).
import { readGlad } from '@gladoffice/artboard/export/glad-package'
import { setRegionMark } from '@gladoffice/platform/region'
import { afterEach, expect, it } from 'vitest'
import { chartFilm } from '../src/chart-film'

afterEach(() => setRegionMark('region', undefined))

it("a table becomes a video document that writes its values by the user's Region", async () => {
  setRegionMark('region', 'DE')
  const bytes = await chartFilm(
    {
      names: ['Lisbon', 'Porto'],
      periods: ['2022', '2023'],
      values: [
        [1, 2.5],
        [2, 1],
      ],
    },
    { kind: 'race', title: 'Stays', seconds: 14, portrait: true, rest: 'Other' },
  )
  const doc = await readGlad(bytes)
  expect(doc).toMatchObject({ kind: 'video', name: 'Stays', width: 1080 })
  expect(JSON.stringify(doc.pages[2])).toContain('2,5')
})
