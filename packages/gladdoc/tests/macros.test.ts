// SPDX-License-Identifier: Apache-2.0
// Macros in a .gladdoc (docs/spec/gladdoc.md, Macros; conversions.md, 11): a .gladdoc made from
// a .docm keeps the VBA project as raw parts and the macro-enabled content type, so it decodes
// to the .docm again.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { docxToGladdoc, gladdocToDocx, packGladdoc, unpackGladdoc } from '../src/index'

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const VBA = 'http://schemas.microsoft.com/office/2006/relationships/vbaProject'
const DOCM = 'application/vnd.ms-word.document.macroEnabled.main+xml'
const PROJECT = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3, 0, 255])

/** a .docm the way Word writes one: the VBA project, its data part and their relationships */
const docm = () =>
  zipSync({
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        '<Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/>' +
        `<Override PartName="/word/document.xml" ContentType="${DOCM}"/>` +
        '<Override PartName="/word/vbaData.xml" ContentType="application/vnd.ms-word.vbaData+xml"/></Types>',
    ),
    '_rels/.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`,
    ),
    'word/_rels/document.xml.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${RELS}"><Relationship Id="rId9" Type="${VBA}" Target="vbaProject.bin"/></Relationships>`,
    ),
    'word/document.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="${W}"><w:body><w:p><w:r><w:t>Macros inside</w:t></w:r></w:p></w:body></w:document>`,
    ),
    'word/vbaProject.bin': PROJECT,
    'word/_rels/vbaProject.bin.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="http://schemas.microsoft.com/office/2006/relationships/wordVbaData" Target="vbaData.xml"/></Relationships>`,
    ),
    'word/vbaData.xml': strToU8(
      '<wne:vbaSuppData xmlns:wne="http://schemas.microsoft.com/office/word/2006/wordml"/>',
    ),
  })

describe('macros in a .gladdoc', () => {
  it('a docm round-trips through .gladdoc with its VBA project and its macro-enabled type', () => {
    const files = unpackGladdoc(packGladdoc(docxToGladdoc(docm())))
    // the project is a raw part of the package, as the docm holds it
    expect([...files.keys()].filter((name) => /vbaProject/.test(name)).length).toBeGreaterThan(0)
    const back = unzipSync(gladdocToDocx(files))
    expect(back['word/vbaProject.bin']).toEqual(PROJECT)
    expect(back['word/vbaData.xml']).toBeDefined()
    expect(strFromU8(back['[Content_Types].xml']!)).toContain(DOCM)
    const rels = strFromU8(back['word/_rels/document.xml.rels']!)
    expect(rels).toContain(VBA)
    expect(rels).toContain('vbaProject.bin')
    expect(strFromU8(back['word/_rels/vbaProject.bin.rels']!)).toContain('vbaData.xml')
    // and it encodes to the same .gladdoc again
    expect(packGladdoc(docxToGladdoc(gladdocToDocx(files)))).toEqual(
      packGladdoc(docxToGladdoc(docm())),
    )
  })
})
