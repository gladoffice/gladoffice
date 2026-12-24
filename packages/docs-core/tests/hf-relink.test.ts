// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-shared-agent.md, Sections: a section linked to the previous one and then
// unlinked saves its copy into a new part of its own, its reference swapped to it.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { parseDocx, readSections, saveDocx, type ParsedDocFull } from '@gladoffice/docx-engine'
import { expect, it } from 'vitest'
import { setHf, type HfStore } from '../src/ai/hf-access'
import { hfSaveOptions, resolveHf, type HfSectionState } from '../src/editor/hf-sections'
import { hfEditText } from '../src/editor/hf-text'

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const REL = 'http://schemas.openxmlformats.org/package/2006/relationships'
const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
)

type Kind = 'header' | 'footer'
type Variant = 'default' | 'first' | 'even'
interface Slot {
  kind: Kind
  variant: Variant
}
const SLOTS: Slot[] = [
  { kind: 'header', variant: 'default' },
  { kind: 'footer', variant: 'default' },
  { kind: 'header', variant: 'first' },
  { kind: 'header', variant: 'even' },
]
const label = ({ kind, variant }: Slot, si: number) => `${kind} ${variant}, section ${si}`

/** a header or footer with a picture watermark (wm-<name>.png) and one line of text */
const partXml = (kind: Kind, name: string) => {
  const root = kind === 'header' ? 'w:hdr' : 'w:ftr'
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><${root} xmlns:w="${W}" xmlns:r="${R}"` +
    ' xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">' +
    '<w:p><w:r><w:pict><v:shape id="WordPictureWatermark1" type="#_x0000_t75" style="position:absolute;' +
    'margin-left:0;margin-top:0;width:200pt;height:100pt;z-index:-251658240;mso-position-horizontal:center;' +
    'mso-position-horizontal-relative:margin;mso-position-vertical:center;mso-position-vertical-relative:margin">' +
    `<v:imagedata r:id="rId1" o:title="${name}"/></v:shape></w:pict></w:r></w:p>` +
    `<w:p><w:r><w:t>Head ${name}</w:t></w:r></w:p></${root}>`
  )
}
const partRels = (name: string) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${REL}">` +
  `<Relationship Id="rId1" Type="${R}/image" Target="media/wm-${name}.png"/></Relationships>`

/**
 * Sections A, B, C, D, each with one reference of the slot: A names part 1 (watermark a),
 * B and C part 2 (b), D part 3 (c)
 */
const REFS = ['rId20', 'rId21', 'rId21', 'rId22']
const NAMES = ['a', 'b', 'b', 'c']

function fourSections({ kind, variant }: Slot): Uint8Array {
  const ref = (rId: string) =>
    `<w:${kind}Reference w:type="${variant}" r:id="${rId}"/>` +
    (variant === 'first' ? '<w:titlePg/>' : '')
  const para = (text: string, rId: string) =>
    `<w:p><w:pPr><w:sectPr>${ref(rId)}</w:sectPr></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`
  const body =
    para('A', 'rId20') +
    para('B', 'rId21') +
    para('C', 'rId21') +
    '<w:p><w:r><w:t>D</w:t></w:r></w:p>' +
    `<w:sectPr>${ref('rId22')}</w:sectPr>`
  const partType = `application/vnd.openxmlformats-officedocument.wordprocessingml.${kind}+xml`
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        [1, 2, 3]
          .map((n) => `<Override PartName="/word/${kind}${n}.xml" ContentType="${partType}"/>`)
          .join('') +
        '</Types>',
    ),
    '_rels/.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${REL}">` +
        `<Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`,
    ),
    'word/document.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${body}</w:body></w:document>`,
    ),
    'word/_rels/document.xml.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${REL}">` +
        [1, 2, 3]
          .map(
            (n) => `<Relationship Id="rId${19 + n}" Type="${R}/${kind}" Target="${kind}${n}.xml"/>`,
          )
          .join('') +
        '</Relationships>',
    ),
  }
  for (const [i, name] of ['a', 'b', 'c'].entries()) {
    files[`word/${kind}${i + 1}.xml`] = strToU8(partXml(kind, name))
    files[`word/_rels/${kind}${i + 1}.xml.rels`] = strToU8(partRels(name))
    files[`word/media/wm-${name}.png`] = PNG
  }
  return zipSync(files)
}

/**
 * The slot's part each section's reference names, with its rels, in a saved file; null for a
 * section without that reference. The reparsed sections must name the same relationships.
 */
async function sectionParts(bytes: Uint8Array, { kind, variant }: Slot) {
  const files = unzipSync(bytes)
  const text = (path: string) => (files[path] ? strFromU8(files[path]) : '')
  const docRels = text('word/_rels/document.xml.rels')
  const sectPrs = text('word/document.xml').match(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g) ?? []
  const reparsed = readSections(await parseDocx(bytes))
  expect(reparsed).toHaveLength(sectPrs.length)
  return sectPrs.map((sectPr, i) => {
    const refs = [
      ...sectPr.matchAll(new RegExp(`<w:${kind}Reference\\b[^>]*r:id="([^"]+)"`, 'g')),
    ].filter((m) => m[0].includes(`w:type="${variant}"`))
    expect(refs.length, sectPr).toBeLessThanOrEqual(1)
    const rId = refs[0]?.[1]
    expect(reparsed[i]![kind === 'header' ? 'headerRefs' : 'footerRefs'][variant]).toBe(rId)
    if (!rId) return null
    const target = new RegExp(`Id="${rId}"[^>]*Target="([^"]+)"`).exec(docRels)![1]!
    const path = `word/${target}`
    return { path, xml: text(path), rels: text(path.replace('word/', 'word/_rels/') + '.rels') }
  })
}

const partNames = (bytes: Uint8Array) =>
  Object.keys(unzipSync(bytes)).filter((f) => /^word\/(header|footer)\d+\.xml$/.test(f))

function storeOf(parsed: ParsedDocFull) {
  let state: HfSectionState = { sections: readSections(parsed), edits: {}, links: {}, parsed }
  const store: HfStore = {
    state: () => state,
    setEdits: (edits) => (state = { ...state, edits }),
    setLinks: (links) => (state = { ...state, links }),
    variantOn: () => false,
    setVariant: () => {},
  }
  return { store, state: () => state }
}

function originalBlocks(parsed: ParsedDocFull) {
  // the trailing sectPr is written by the saver itself
  return parsed.blocks
    .filter((b) => !b.hidden)
    .map((b) => ({ kind: 'original' as const, docxIndex: b.docxIndex! }))
}

it('a section linked to the previous one and unlinked again saves into a new part: no old watermark comes back, no shared part is overwritten', async () => {
  for (const slot of SLOTS) {
    const bytes = fourSections(slot)
    const before = await sectionParts(bytes, slot)
    // B and C are saved through the per-section options, D (the last) through the trailing ones
    for (const si of [1, 2, 3]) {
      const at = label(slot, si)
      const parsed = await parseDocx(bytes)
      const { store, state } = storeOf(parsed)
      const req = { kind: slot.kind, view: slot.variant, section: si }
      expect(setHf(store, { ...req, linkToPrevious: true }), at).toBeNull()
      expect(setHf(store, { ...req, linkToPrevious: false }), at).toBeNull()
      expect(setHf(store, { ...req, text: 'Mine' }), at).toBeNull()
      // until saved, every other section shows its own part unchanged (the watermark's
      // paragraph is an empty line)
      for (const other of [0, 1, 2, 3].filter((j) => j !== si))
        expect(hfEditText(resolveHf(state(), other, slot.kind, slot.variant).value!), at).toBe(
          `\nHead ${NAMES[other]}`,
        )
      const out = await saveDocx(parsed, originalBlocks(parsed), hfSaveOptions(state()))
      const saved = await sectionParts(out, slot)
      for (const other of [0, 1, 2, 3].filter((j) => j !== si))
        expect(saved[other], at).toEqual(before[other])
      const own = saved[si]!
      expect(
        before.map((b) => b!.path),
        at,
      ).not.toContain(own.path)
      expect(own.xml, at).toContain('Mine')
      expect(strFromU8(unzipSync(out)['[Content_Types].xml']!), at).toContain(
        `<Override PartName="/${own.path}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${slot.kind}+xml"/>`,
      )
      // the copy carries the previous section's watermark, never its own old one
      expect(own.rels, at).toContain(`media/wm-${NAMES[si - 1]}.png`)
      if (REFS[si] !== REFS[si - 1]) expect(own.rels, at).not.toContain(`media/wm-${NAMES[si]}.png`)
    }
  }
})

it('a section linked, unlinked and linked again saves no new part and drops its reference', async () => {
  for (const slot of SLOTS) {
    const bytes = fourSections(slot)
    const before = await sectionParts(bytes, slot)
    for (const si of [1, 3]) {
      const at = label(slot, si)
      const parsed = await parseDocx(bytes)
      const { store, state } = storeOf(parsed)
      const req = { kind: slot.kind, view: slot.variant, section: si }
      for (const linkToPrevious of [true, false, true])
        expect(setHf(store, { ...req, linkToPrevious }), at).toBeNull()
      const out = await saveDocx(parsed, originalBlocks(parsed), hfSaveOptions(state()))
      // a part that this section alone used goes with its reference
      const kept = before.flatMap((part, j) => (j !== si && part ? [part.path] : []))
      const gone = before[si]!.path
      expect(partNames(out), at).toEqual(
        partNames(bytes).filter((name) => name !== gone || kept.includes(name)),
      )
      const saved = await sectionParts(out, slot)
      expect(saved[si], at).toBeNull()
      for (const other of [0, 1, 2, 3].filter((j) => j !== si))
        expect(saved[other], at).toEqual(before[other])
    }
  }
})

it('Link to Previous off on a section that already has its own part changes nothing', async () => {
  for (const slot of SLOTS) {
    const parsed = await parseDocx(fourSections(slot))
    const { store, state } = storeOf(parsed)
    const at = label(slot, 1)
    expect(
      setHf(store, { kind: slot.kind, view: slot.variant, section: 1, linkToPrevious: false }),
      at,
    ).toBeNull()
    expect(state().edits, at).toEqual({})
    expect(hfSaveOptions(state()), at).toEqual({})
  }
})
