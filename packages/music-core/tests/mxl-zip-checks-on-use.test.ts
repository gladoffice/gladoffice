// SPDX-License-Identifier: Apache-2.0
// quality.md (Budgets, First-open time): the zip checks of a compressed MusicXML (.mxl) load
// with the first .mxl, not with the editor; a failed load of them (offline before they were
// cached, an aborted chunk) refuses the .mxl, it never opens it unchecked
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { importMusicXml } from '../src/interchange/musicxml'

vi.mock('@gladoffice/zip-gate', () => {
  throw new Error('Failed to fetch dynamically imported module')
})

const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`./fixtures/musicxml/${name}`, import.meta.url)))

describe('the .mxl zip checks load on use', () => {
  it('a failed load refuses the .mxl; a plain MusicXML file opens without them', async () => {
    await expect(importMusicXml(fixture('openscore/lc6019054.mxl'))).rejects.toThrow()
    expect((await importMusicXml(fixture('events.musicxml'))).doc.tracks.length).toBeGreaterThan(0)
  })
})
