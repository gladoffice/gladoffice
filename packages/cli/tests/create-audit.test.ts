// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
/** create --audit runs the local geometry audit on the bytes just written. */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { imageBlocks } from '../src/mcp/run'
import { run, tempDir } from './helpers'

function deckSpec(dir: string): string {
  const spec = join(dir, 'deck.json')
  writeFileSync(
    spec,
    JSON.stringify({
      pages: [
        {
          background: '#101A2B',
          elements: [
            {
              type: 'text',
              x: 80,
              y: 60,
              w: 600,
              h: 60,
              paragraphs: [
                { runs: [{ text: 'Hello deck', sizePt: 32, bold: true, color: '#FFFFFF' }] },
              ],
            },
          ],
        },
      ],
    }),
  )
  return spec
}

describe('create --audit', () => {
  it('rejects --audit for other types instead of ignoring it', async () => {
    const dir = tempDir()
    const md = join(dir, 'a.md')
    writeFileSync(md, '# x')
    const r = await run([
      'create',
      '--type',
      'docx',
      '--from',
      md,
      '--out',
      join(dir, 'a.docx'),
      '--audit',
      '--json',
    ])
    expect(r.code).toBe(1)
    expect(r.json().message).toContain('--type pptx')
  })

  it('MCP image blocks pick up detail.previews, not just detail.files', () => {
    const dir = tempDir()
    const png = join(dir, 'preview.png')
    writeFileSync(png, Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    const { images, omitted } = imageBlocks({
      status: 'ok',
      command: 'create',
      summary: 'created deck',
      // spec-directory builds list page file names in detail.files; only the
      // object entries with a path (detail.previews) are PNGs to attach
      detail: { files: ['01.json', '02.json'], previews: [{ slide: 0, path: png }] },
    })
    expect(omitted).toBe(0)
    expect(images).toHaveLength(1)
    expect(images[0]!.mimeType).toBe('image/png')
  })

  it('--audit reports the geometry audit of the deck it just built', async () => {
    const dir = tempDir()
    const out = join(dir, 'deck.pptx')
    const r = await run([
      'create',
      '--type',
      'pptx',
      '--spec',
      deckSpec(dir),
      '--out',
      out,
      '--audit',
      '--json',
    ])
    expect(r.code).toBe(0)
    const audit = r.json().detail.audit
    expect(audit.counts).toEqual({ error: 0, warning: 0 })
    expect(audit.issues).toEqual([])
    expect(audit.slides).toEqual([expect.objectContaining({ slide: 0 })])
  })
})
