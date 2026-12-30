// SPDX-License-Identifier: Apache-2.0
// docs/spec/document-accessibility.md, Part A: `docs check` lists what the Docs editor's
// Check Accessibility finds.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg=='

interface Issue {
  code: string
  accessibility?: true
  blockIndex?: number
  blockId?: string
  pictureIndex?: number
  suggest?: Record<string, unknown>
}

it('docs check lists what the accessibility panel finds, and its suggested ops settle it', async () => {
  const dir = tempDir()
  const md = join(dir, 'report.md')
  const docx = join(dir, 'report.docx')
  const ops = join(dir, 'ops.json')
  writeFileSync(join(dir, 'lake.png'), Buffer.from(PNG, 'base64'))
  writeFileSync(
    md,
    `# Report\n\n### Costs\n\nRead [here](https://example.org/costs) what the year cost us.\n\n![](lake.png)\n\nThe lake in spring.\n`,
  )
  expect((await run(['convert', md, '--to', 'docx', '--out', docx])).code).toBe(0)
  const issues = async () => {
    const res = await run(['docs', 'check', docx, '--json'])
    expect(res.code, res.stdout + res.stderr).toBe(0)
    return (res.json().detail.issues as Issue[]).filter((i) => i.accessibility)
  }
  const apply = async (list: unknown[]) => {
    writeFileSync(ops, JSON.stringify(list))
    const res = await run(['docs', 'apply', docx, '--ops', ops, '--force', '--json'])
    expect(res.code, res.stdout + res.stderr).toBe(0)
  }

  const found = await issues()
  expect(found.map((i) => i.code)).toEqual(
    expect.arrayContaining(['heading_skip', 'link_text', 'missing_alt_text']),
  )
  const skip = found.find((i) => i.code === 'heading_skip')!
  expect(skip).toMatchObject({
    blockIndex: 1,
    suggest: { op: 'setHeadingLevel', target: { id: skip.blockId }, level: 2 },
  })
  const picture = found.find((i) => i.code === 'missing_alt_text')!
  await apply([
    ...found.flatMap((i) => (i.suggest ? [i.suggest] : [])),
    {
      op: 'setAltText',
      target: { blockIndexes: [picture.blockIndex] },
      ...(picture.pictureIndex === undefined ? {} : { pictureIndex: picture.pictureIndex }),
      text: 'The lake in spring',
    },
  ])
  // the link's words are the author's to choose
  expect((await issues()).map((i) => i.code)).toEqual(['link_text'])
  const read = await run(['docs', 'read', docx, '--json'])
  expect(read.stdout).toContain('"alt":"The lake in spring"')
}, 120_000)
