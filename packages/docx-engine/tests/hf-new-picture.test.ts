// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-shared-agent.md, Pictures: a picture added to a header or footer lands its
// media once and gets an image relationship in the part's own rels file.
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import {
  parseDocx,
  readSections,
  saveDocx,
  type HeaderFooter,
  type HfParagraph,
} from '../src/index'
import { TINY_PNG_BASE64, buildLetterheadSectionsDocx } from './helpers/build-docx'

const pictureLine: HfParagraph = {
  align: 'right',
  runs: [
    {
      text: '',
      image: {
        dataUrl: '',
        xml: '',
        newImage: { base64: TINY_PNG_BASE64, mime: 'image/png', widthPx: 30, heightPx: 15 },
      },
    },
  ],
}

it('a new picture in a header gets its own relationship that resolves after a round trip', async () => {
  const parsed = await parseDocx(await buildLetterheadSectionsDocx())
  const sections = readSections(parsed)
  const withPicture = (hf: HeaderFooter): HeaderFooter => ({
    ...hf,
    paras: [...(hf.paras ?? []), pictureLine],
  })
  const own = parsed.hfParts!.rId20!
  const saved = await saveDocx(
    parsed,
    parsed.blocks.map((b) => ({ kind: 'original' as const, docxIndex: b.docxIndex! })),
    {
      // the letterhead part (it already has rId1 for its logo) and a new part for the last section
      sectionHf: [
        {
          lastBlockIndex: sections[0]!.lastBlockIndex,
          kind: 'header',
          hf: withPicture({ text: own.text, paras: own.paras }),
        },
      ],
      header: withPicture({ text: 'Last', paras: [{ runs: [{ text: 'Last' }] }] }),
    },
  )
  const zip = await JSZip.loadAsync(saved)
  const reparsed = await parseDocx(saved)
  const parts = Object.values(reparsed.hfParts!)
  const letterhead = parts.find((p) => p.text.includes('Letterhead'))!
  const last = parts.find((p) => p.text.includes('Last'))!
  // every picture resolves through its part's rels to landed bytes (picture-only lines are
  // strip lines, their pictures runs)
  const pictures = (part: (typeof parts)[number]) => [
    ...(part.images ?? []).map((im) => im.dataUrl.slice(0, 15)),
    ...(part.paras ?? []).flatMap((p) =>
      p.runs.flatMap((r) => (r.image ? [r.image.dataUrl.slice(0, 15)] : [])),
    ),
  ]
  expect(pictures(letterhead)).toEqual(['data:image/png;', 'data:image/png;'])
  expect(pictures(last)).toEqual(['data:image/png;'])
  const rels = await zip.file('word/_rels/header1.xml.rels')!.async('string')
  expect(rels.match(/<Relationship /g)).toHaveLength(2)
  expect(Object.keys(zip.files).filter((f) => f.startsWith('word/media/image-'))).toHaveLength(1)
})

it('a logo in a paragraph of its own is a strip line: drawn inline, kept once on a text edit, gone when deleted', async () => {
  const parsed = await parseDocx(await buildLetterheadSectionsDocx())
  const part = parsed.hfParts!.rId20!
  // the logo paragraph is the part's first line, its picture a run with its drawing
  const logoLine = part.paras![0]!
  expect(logoLine.runs).toHaveLength(1)
  expect(logoLine.runs[0]!.image?.dataUrl).toMatch(/^data:image\/png;base64,/)
  expect(logoLine.runs[0]!.image?.xml).toContain('r:embed="rId1"')
  expect(part.images ?? []).toEqual([])
  const sections = readSections(parsed)
  const save = (paras: HfParagraph[]) =>
    saveDocx(
      parsed,
      parsed.blocks.map((b) => ({ kind: 'original' as const, docxIndex: b.docxIndex! })),
      {
        sectionHf: [
          { lastBlockIndex: sections[0]!.lastBlockIndex, kind: 'header', hf: { text: '', paras } },
        ],
      },
    )
  const header = async (bytes: Uint8Array) =>
    (await JSZip.loadAsync(bytes)).file('word/header1.xml')!.async('string')
  // a text edit writes the logo line back once, where it was
  const edited = part.paras!.map((p) =>
    p.runs[0]?.text === 'Letterhead' ? { ...p, runs: [{ text: 'Letterhead Ltd' }] } : p,
  )
  const kept = await header(await save(edited))
  expect(kept.match(/<w:drawing>/g)).toHaveLength(1)
  expect(kept.indexOf('<w:drawing>')).toBeLessThan(kept.indexOf('Letterhead Ltd'))
  // deleting the line deletes the picture
  const gone = await header(await save(edited.slice(1)))
  expect(gone).not.toContain('<w:drawing>')
  expect(gone).toContain('Letterhead Ltd')
})
