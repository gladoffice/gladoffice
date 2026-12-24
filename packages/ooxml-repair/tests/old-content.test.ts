// SPDX-License-Identifier: Apache-2.0
// What a package still tells of its content as last saved goes with a changed save
// (docs/spec/office-hidden-data.md, Every changed save).
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { removeHiddenData } from '../src/hidden-data/index'
import { writeDocInfo } from '../src/doc-info-write'
import { dropOldContentFrom } from '../src/old-content'
import type { Kind } from '../src/package'
import { withOldContent } from './old-content-fixture'
import { hiddenDocx, hiddenPptx, hiddenXlsx } from './hidden-fixtures'

const FILES: [Kind, () => Uint8Array][] = [
  ['docx', hiddenDocx],
  ['xlsx', hiddenXlsx],
  ['pptx', hiddenPptx],
]
/** the parts that hold `needle` */
const holding = (parts: Iterable<[string, Uint8Array]>, needle: string) =>
  [...parts].filter(([, b]) => strFromU8(b, true).includes(needle)).map(([name]) => name)
const entries = (bytes: Uint8Array) => Object.entries(unzipSync(bytes))

describe('old content', () => {
  it.each(FILES)('the thumbnail, the title lists and the links go (%s)', async (kind, make) => {
    const parts = new Map(entries(withOldContent(make())))
    const kept = new Map(parts)
    await dropOldContentFrom(parts, kind)
    for (const old of ['OLD-THUMBNAIL', 'thumbnail', 'TitlesOfParts', 'HeadingPairs', 'OLD-LINK'])
      expect(holding(parts, old), old).toEqual([])
    expect(strFromU8(parts.get('docProps/app.xml')!)).toContain('<Company>Acme Corp</Company>')
    const changed = [...kept.keys()].filter((name) => parts.get(name) !== kept.get(name))
    expect(changed.sort()).toEqual(
      ['_rels/.rels', 'docProps/app.xml', 'docProps/thumbnail.jpeg'].sort(),
    )
  })

  it('a package without any of it keeps every part', async () => {
    const parts = new Map(entries(withOldContent(hiddenPptx())))
    await dropOldContentFrom(parts, 'pptx')
    const kept = new Map(parts)
    await dropOldContentFrom(parts, 'pptx')
    for (const [name, bytes] of kept) expect(parts.get(name), name).toBe(bytes)
  })

  it.each(FILES)(
    'any removal and an Info change drop the title lists too (%s)',
    async (kind, make) => {
      const source = withOldContent(make())
      for (const out of [
        await removeHiddenData(source, kind, ['picture-metadata']),
        await writeDocInfo(source, kind, { title: 'Open plan' }),
      ])
        for (const old of ['OLD-THUMBNAIL', 'TitlesOfParts', 'OLD-LINK'])
          expect(holding(entries(out), old), old).toEqual([])
    },
  )
})
