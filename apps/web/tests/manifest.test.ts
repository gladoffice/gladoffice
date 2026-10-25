// SPDX-License-Identifier: Apache-2.0
// The installed app (PWA) offers to open every document format it edits.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { editors } from '../src/file-kind'

const manifest = JSON.parse(
  readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'),
) as { file_handlers: { accept: Record<string, string[]> }[] }

describe('web app manifest', () => {
  it('handles every document editor’s file types', () => {
    const handled = manifest.file_handlers.flatMap((handler) =>
      Object.values(handler.accept).flat(),
    )
    for (const kind of ['docs', 'sheets', 'slides', 'pdf', 'design', 'music'] as const)
      for (const extension of editors[kind].extensions)
        expect(handled, kind).toContain(`.${extension}`)
  })
})

it('desktop music associations register each notation MIME type', () => {
  const config = JSON.parse(
    readFileSync(new URL('../../desktop/src-tauri/tauri.conf.json', import.meta.url), 'utf8'),
  )
  const associations = config.bundle.fileAssociations as { ext: string[]; mimeType: string }[]
  for (const [ext, mime] of [
    ['musicxml', 'application/vnd.recordare.musicxml+xml'],
    ['mxl', 'application/vnd.recordare.musicxml'],
    ['mid', 'audio/midi'],
    ['midi', 'audio/midi'],
    ['abc', 'text/vnd.abc'],
  ]) {
    expect(associations.find((item) => item.ext.includes(ext!))?.mimeType).toBe(mime)
  }
})
