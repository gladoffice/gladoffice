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
    for (const kind of ['docs', 'sheets', 'slides', 'pdf', 'design'] as const)
      for (const extension of editors[kind].extensions)
        expect(handled, kind).toContain(`.${extension}`)
  })
})
