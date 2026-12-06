// SPDX-License-Identifier: Apache-2.0
// Security review 2026-11-13 (APP-7d, APP-7e): with GLADOFFICE_ALLOWED_ROOTS set, a path
// outside the roots is refused before anything looks at it, so a missing file and an
// existing one outside the roots answer alike, and a caller without a path context is
// refused rather than let through.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readImageSource } from '../src/formats/image-source'
import { inlinePictureSources } from '../src/formats/pictures'
import { inlineLocalFiles } from '../src/formats/pptx'
import { findStageFiles } from '../src/formats/slide-spec'
import { runWorkbookDsl } from '../src/formats/xlsx-dsl'
import { run, tempDir } from './helpers'

const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)
const OUTSIDE = /outside GLADOFFICE_ALLOWED_ROOTS/

async function createWorkbook(dir: string): Promise<string> {
  const table = join(dir, 'rows.json')
  writeFileSync(
    table,
    JSON.stringify([
      ['a', 'b'],
      [1, 2],
    ]),
  )
  const out = join(dir, 'book.xlsx')
  expect((await run(['create', '--type', 'xlsx', '--from', table, '--out', out])).code).toBe(0)
  return out
}

function setup() {
  const root = tempDir()
  const outside = tempDir()
  const present = join(outside, 'secret.png')
  writeFileSync(present, PNG_1PX)
  const missing = join(outside, 'missing.png')
  const ctx = { cwd: root, env: { ...process.env, GLADOFFICE_ALLOWED_ROOTS: root } }
  return { root, present, missing, ctx }
}

describe('paths outside the allowed roots are refused before they are probed', () => {
  it('an image source: a file there and a missing one are both refused', async () => {
    const { present, missing, ctx } = setup()
    await expect(readImageSource(present, ctx)).rejects.toThrow(OUTSIDE)
    await expect(readImageSource(missing, ctx)).rejects.toThrow(OUTSIDE)
  })

  it('a design picture src: a file there and a missing one are both refused', () => {
    const { present, missing, ctx } = setup()
    const ops = (src: string) => [{ op: 'addElement', element: { type: 'image', src } }]
    expect(() => inlinePictureSources(ops(present), ctx, null)).toThrow(OUTSIDE)
    expect(() => inlinePictureSources(ops(missing), ctx, null)).toThrow(OUTSIDE)
  })

  it('a slide picture: a file there is left as it is, like a missing one', async () => {
    const { present, missing, ctx } = setup()
    for (const bytes of [present, missing]) {
      const [op] = await inlineLocalFiles([{ op: 'addPicture', bytes } as never], ctx)
      expect((op as unknown as { bytes: unknown }).bytes).toBe(bytes)
    }
  })

  it('a reused slide: a deck there and a missing one get the same refusal', async () => {
    const { present, missing, ctx } = setup()
    const refusals = await Promise.all(
      [present, missing].map((from) =>
        inlineLocalFiles([{ op: 'pasteSlide', afterIndex: 0, from } as never], ctx).then(
          () => '',
          (err: Error) => err.message.replace(from, '<from>'),
        ),
      ),
    )
    expect(refusals[0]).toContain('from must be a .pptx file you can read')
    expect(refusals[1]).toBe(refusals[0])
  })

  it('a sheet image: a file there and a missing one get the same refusal', async () => {
    const { root, present, missing, ctx } = setup()
    const book = readFileSync(await createWorkbook(root))
    const add = (path: string) =>
      runWorkbookDsl(book, [{ op: 'addImage', path, anchorCell: 'B2' }], undefined, ctx)
    await expect(add(present)).rejects.toThrow(OUTSIDE)
    await expect(add(missing)).rejects.toThrow(OUTSIDE)
  })

  it('a sheet image without a path context is refused, not read', async () => {
    const { root, present } = setup()
    const book = readFileSync(await createWorkbook(root))
    await expect(
      runWorkbookDsl(
        book,
        [{ op: 'addImage', path: present, anchorCell: 'B2' }],
        undefined,
        undefined as never,
      ),
    ).rejects.toThrow(/path context/)
  })

  it('a deck stage folder: an outline beside it outside the roots is not looked at', () => {
    const outside = tempDir()
    const root = join(outside, 'deck')
    mkdirSync(root)
    writeFileSync(join(outside, 'outline.json'), '{}')
    const ctx = { cwd: root, env: { ...process.env, GLADOFFICE_ALLOWED_ROOTS: root } }
    expect(findStageFiles(root, ctx)).toEqual({})
  })
})
