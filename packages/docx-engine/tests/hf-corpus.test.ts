// SPDX-License-Identifier: Apache-2.0
// Every line of every header and footer of the repository's Word files, edited alone and saved
// twice (docs/spec/docs-source-roundtrip.md, Save fidelity).
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { hfPartParagraphs } from '../src/glad/hf-paragraphs'
import { parseDocx, saveDocx, type HfParagraph } from '../src/index'
import { buildDocx } from './helpers/build-docx'

const ROOT = join(__dirname, '../../..')
const FOLDERS = [
  'fixtures/docs',
  'fixtures/generated',
  'apps/docs/tests/pagination-corpus/docx',
  'e2e/assets',
  'e2e/fixtures/docs',
  'e2e/fixtures/conversion-matrix',
]

/** the distinct header and footer parts, by "file part" */
async function corpusParts() {
  const parts = new Map<string, string>()
  for (const folder of FOLDERS)
    for (const name of readdirSync(join(ROOT, folder)).filter((f) => f.endsWith('.docx'))) {
      const bytes = readFileSync(join(ROOT, folder, name))
      if (bytes.subarray(0, 2).toString() !== 'PK') continue
      const zip = await JSZip.loadAsync(bytes)
      for (const path of Object.keys(zip.files).filter((p) => /^word\/(header|footer)\d/.test(p)))
        parts.set(await zip.file(path)!.async('string'), `${name} ${path}`)
    }
  return parts
}

/** a small document whose footer is the part (a header's root is renamed) */
const documentWith = async (xml: string) =>
  parseDocx(
    await buildDocx({
      bodyXml: '<w:p><w:r><w:t>body</w:t></w:r></w:p>',
      extraRels:
        '<Relationship Id="rId62" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>',
      extraParts: [
        {
          path: 'word/footer1.xml',
          xml: xml.replace(/(<\/?w:)hdr\b/g, '$1ftr'),
          contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml',
        },
      ],
      sectPrExtra: '<w:footerReference w:type="default" r:id="rId62"/>',
    }),
  )

type ParsedDoc = Awaited<ReturnType<typeof documentWith>>
const partOf = async (doc: ParsedDoc) =>
  (await JSZip.loadAsync(doc.internal.originalBytes)).file('word/footer1.xml')!.async('string')
const textsOf = (paras: HfParagraph[] | null | undefined) =>
  (paras ?? []).map((p) =>
    [p.runs, ...(p.cells?.flatMap((c) => c.paras) ?? [])]
      .map((runs) => runs.map((r) => r.text).join(''))
      .join('|'),
  )
const count = (xml: string, tag: string) => xml.split(`<${tag}`).length

it('an edited line changes its own paragraph only, twice', async () => {
  const parts = await corpusParts()
  let edits = 0
  for (const [xml, name] of parts) {
    const opened = await documentWith(xml)
    for (let line = 0; line < (opened.footerParas?.length ?? 0); line++) {
      let doc = opened
      let before = await partOf(doc)
      for (const round of ['first', 'second']) {
        const at = `${name}, line ${line}, ${round} save`
        const para = doc.footerParas![line]!
        // a table's rows are shown, not edited here
        if (para.cells) break
        const paras = doc.footerParas!.map((p) =>
          p === para ? { ...p, runs: [...p.runs, { text: '!' }] } : p,
        )
        const saved = await saveDocx(doc, [{ kind: 'original', docxIndex: 0 }], {
          footer: { text: '', paras },
        })
        const next = await parseDocx(saved)
        const after = await partOf(next)
        const [old, now] = [before, after].map((part) =>
          hfPartParagraphs(part).map((p) => part.slice(p.start, p.end)),
        )
        expect(now!.length, at).toBe(old!.length)
        const changed = old!.flatMap((p, i) => (p === now![i] ? [] : [i]))
        expect(changed.length, at).toBe(para.locked ? 0 : 1)
        if (para.source !== undefined && !para.locked) expect(changed, at).toEqual([para.source])
        for (const tag of ['w:drawing', 'w:pict', 'w:object', 'w:tbl>', 'w:sdt>', 'v:textpath'])
          expect(count(after, tag), `${at}, ${tag}`).toBe(count(before, tag))
        const texts = textsOf(doc.footerParas)
        if (!para.locked) texts[line] += '!'
        expect(textsOf(next.footerParas), at).toEqual(texts)
        doc = next
        before = after
        edits++
      }
    }
  }
  expect(edits).toBeGreaterThan(50)
}, 60_000)
