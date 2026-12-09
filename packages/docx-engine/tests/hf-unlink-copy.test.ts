// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-shared-agent.md, Sections: Link to Previous switched off copies the
// inherited part whole, with its relationships, as Word does.
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { parseDocx, readSections, saveDocx, type HeaderFooter } from '../src/index'
import { buildLetterheadSectionsDocx } from './helpers/build-docx'

it("a section unlinked from a header with a logo gets a copy with the picture's relationship", async () => {
  const parsed = await parseDocx(await buildLetterheadSectionsDocx())
  const sections = readSections(parsed)
  const part = parsed.hfParts!.rId20!
  const copy = (text: string): HeaderFooter => ({
    text,
    sourcePart: 'rId20',
    paras: part.paras.map((p) =>
      p.runs.some((r) => r.text === 'Letterhead') ? { ...p, runs: [{ text }] } : p,
    ),
  })
  // section 1 through sectionHf, the last one through the trailing options
  const saved = await saveDocx(
    parsed,
    parsed.blocks.map((b) => ({ kind: 'original' as const, docxIndex: b.docxIndex! })),
    {
      sectionHf: [{ lastBlockIndex: sections[1]!.lastBlockIndex, kind: 'header', hf: copy('Two') }],
      header: copy('Three'),
    },
  )
  const zip = await JSZip.loadAsync(saved)
  const reparsed = await parseDocx(saved)
  const parts = Object.values(reparsed.hfParts!)
  for (const text of ['Two', 'Three']) {
    const own = parts.find((p) => p.paras.some((q) => q.runs.some((r) => r.text === text)))!
    // the logo is a picture line (a run), its relationship resolved in the copy
    const logos = own.paras.flatMap((p) =>
      p.runs.filter((r) => r.image?.dataUrl.startsWith('data:image/png')),
    )
    expect(logos, text).toHaveLength(1)
    expect(
      own.paras.some((p) => p.cells),
      text,
    ).toBe(true)
  }
  const names = Object.keys(zip.files).filter((f) => /^word\/_rels\/header\d+\.xml\.rels$/.test(f))
  expect(names).toHaveLength(3)
  expect(await zip.file('word/header1.xml')!.async('string')).toContain('Letterhead')
})
