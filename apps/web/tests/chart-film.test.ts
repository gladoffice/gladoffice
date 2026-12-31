// SPDX-License-Identifier: Apache-2.0
// The shell's chart film for Sheets (docs/spec/data-film.md).
import { readGlad } from '@gladoffice/artboard/export/glad-package'
import { setRegionMark } from '@gladoffice/platform/region'
import { afterEach, expect, it } from 'vitest'
import { chartFilm, readChartFilm } from '../src/chart-film'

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

it('a film says what it was made with, and is made again', async () => {
  const table = {
    names: ['Lisbon', 'Porto'],
    periods: ['2022', '2023'],
    values: [
      [1, 2],
      [2, 1],
    ],
  }
  const options = {
    kind: 'race',
    style: 'editorial',
    title: 'Stays',
    seconds: 20,
    portrait: false,
  } as const
  const bytes = await chartFilm(table, { ...options, rest: 'Other' })
  expect(await readChartFilm(bytes)).toEqual(options)
  expect(await readChartFilm(new Uint8Array([1, 2, 3]))).toBeNull()
  const again = await readGlad(
    await chartFilm(
      {
        ...table,
        values: [
          [1, 7],
          [2, 1],
        ],
      },
      { ...options, rest: 'Other' },
      bytes,
    ),
  )
  expect(again.id).toBe((await readGlad(bytes)).id)
  expect(JSON.stringify(again.pages[2])).toContain('"7"')
})
