// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { mergePPrFormat, parseDocx, type ParaFormat } from '../src/index'
import { buildDocx } from './helpers/build-docx'

// docs/spec/docs-format-dialogs-ui.md, Indents in characters, spacing in lines

const para = (pPr: string) => `<w:p><w:pPr>${pPr}</w:pPr><w:r><w:t>body</w:t></w:r></w:p>`

/** as the editor hands a paragraph back: its values, without what the file said in characters */
const edited = (format: ParaFormat | undefined): ParaFormat => ({
  ...format,
  charIndents: undefined,
})

async function blocks(bodyXml: string, sectPrExtra?: string) {
  return (await parseDocx(await buildDocx({ bodyXml, sectPrExtra }))).blocks
}

describe('spacing in lines', () => {
  it('a line is 12 pt without a line grid and the grid pitch with one', async () => {
    const plain = await blocks(para('<w:spacing w:beforeLines="100" w:afterLines="50"/>'))
    expect(plain[0].format?.spaceBefore).toBe(240)
    expect(plain[0].format?.spaceAfter).toBe(120)
    const grid = await blocks(
      para('<w:spacing w:beforeLines="100" w:afterLines="50"/>'),
      '<w:docGrid w:type="lines" w:linePitch="312"/>',
    )
    expect(grid[0].format?.spaceBefore).toBe(312)
    expect(grid[0].format?.spaceAfter).toBe(156)
  })

  it('a line value overrides its twips twin and a zero leaves the twips in force', async () => {
    const b = await blocks(
      para('<w:spacing w:before="100" w:beforeLines="50" w:after="200" w:afterLines="0"/>'),
    )
    expect(b[0].format?.spaceBefore).toBe(120)
    expect(b[0].format?.spaceAfter).toBe(200)
    expect(b[0].format?.linesInForce).toEqual({ before: 50 })
  })
})

describe('spacing in lines from the style chain', () => {
  const styles =
    '<w:style w:type="paragraph" w:styleId="Body"><w:name w:val="Body"/>' +
    '<w:pPr><w:spacing w:beforeLines="100" w:afterLines="50"/></w:pPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="BodyChild"><w:name w:val="BodyChild"/>' +
    '<w:basedOn w:val="Body"/><w:pPr><w:spacing w:afterLines="0" w:after="60"/></w:pPr></w:style>'
  const styled = (id: string, pPr = '') =>
    `<w:p><w:pPr><w:pStyle w:val="${id}"/>${pPr}</w:pPr><w:r><w:t>body</w:t></w:r></w:p>`

  async function styledBlocks(bodyXml: string) {
    return (await parseDocx(await buildDocx({ bodyXml, extraStylesXml: styles }))).blocks
  }

  it('a style line value lays out and layers per side under its children and a direct twips value', async () => {
    const b = await styledBlocks(
      styled('Body') + styled('BodyChild') + styled('Body', '<w:spacing w:before="0"/>'),
    )
    expect(b[0].format).toMatchObject({ spaceBefore: 240, spaceAfter: 120 })
    expect(b[1].format).toMatchObject({ spaceBefore: 240, linesInForce: { before: 100 } })
    expect(b[2].format?.spaceBefore).toBe(240)
  })

  it('an edit keeps an unchanged style line value and cancels a changed one', async () => {
    const [b] = await styledBlocks(styled('Body'))
    expect(
      mergePPrFormat(b.rawPPr!, { ...edited(b.format), align: 'center' }, b.format),
    ).not.toContain('Lines')
    const out = mergePPrFormat(b.rawPPr!, { ...edited(b.format), spaceAfter: 0 }, b.format)
    expect(out).toContain('w:beforeLines="100"')
    expect(out).toContain('w:afterLines="0"')
    const [r] = await styledBlocks(`<w:p>${out}<w:r><w:t>body</w:t></w:r></w:p>`)
    expect(r.format).toMatchObject({ spaceBefore: 240, spaceAfter: 0 })
  })
})

describe('a paragraph in characters and lines keeps its units through an edit', () => {
  const pPr =
    '<w:pPr><w:spacing w:before="156" w:beforeLines="50" w:afterLines="100"/>' +
    '<w:ind w:leftChars="100" w:rightChars="100" w:firstLineChars="200"/></w:pPr>'

  it('a paragraph indented in characters keeps w:firstLineChars through an edit and a save', async () => {
    const [b] = await blocks(`<w:p>${pPr}<w:r><w:t>body</w:t></w:r></w:p>`)
    expect(mergePPrFormat(b.rawPPr!, b.format, b.format)).toBe(pPr)
    const aligned = mergePPrFormat(b.rawPPr!, { ...edited(b.format), align: 'center' }, b.format)
    expect(aligned).toContain('w:firstLineChars="200"')
    expect(aligned).toContain('w:beforeLines="50"')
    const right = mergePPrFormat(b.rawPPr!, { ...edited(b.format), indentRight: 0 }, b.format)
    expect(right).toContain('w:firstLineChars="200"')
    expect(right).toContain('w:leftChars="100"')
    expect(right).toContain('w:rightChars="0"')
    expect(right).toContain('w:right="0"')
  })

  it('an edit in points cancels the character unit it replaces', async () => {
    const [b] = await blocks(`<w:p>${pPr}<w:r><w:t>body</w:t></w:r></w:p>`)
    const out = mergePPrFormat(b.rawPPr!, { ...edited(b.format), indentFirstLine: 720 }, b.format)
    expect(out).toContain('w:firstLine="720"')
    expect(out).toContain('w:firstLineChars="0"')
    const reparsed = await blocks(`<w:p>${out}<w:r><w:t>body</w:t></w:r></w:p>`)
    expect(reparsed[0].format?.indentFirstLine).toBe(720)
  })

  it('an edit of one side in characters or lines keeps the other sides in theirs', async () => {
    const [b] = await blocks(`<w:p>${pPr}<w:r><w:t>body</w:t></w:r></w:p>`)
    const out = mergePPrFormat(
      b.rawPPr!,
      {
        ...edited(b.format),
        indentFirstLine: 720,
        indentChars: { firstLine: 300 },
        spaceAfter: 480,
        spacingLines: { after: 200 },
      },
      b.format,
    )
    for (const attr of [
      'w:firstLineChars="300"',
      'w:leftChars="100"',
      'w:rightChars="100"',
      'w:afterLines="200"',
      'w:beforeLines="50"',
    ])
      expect(out).toContain(attr)
  })

  it('an edit in characters and lines writes them next to their twips twins', async () => {
    const [b] = await blocks(para(''))
    const out = mergePPrFormat(
      b.rawPPr ?? '<w:pPr/>',
      {
        indentFirstLine: 420,
        indentChars: { firstLine: 200 },
        spaceAfter: 312,
        spacingLines: { after: 100 },
      },
      b.format,
    )
    expect(out).toContain('w:firstLineChars="200"')
    expect(out).toContain('w:firstLine="420"')
    expect(out).toContain('w:afterLines="100"')
    const [r] = await blocks(`<w:p>${out}<w:r><w:t>body</w:t></w:r></w:p>`)
    // two characters of the 12 pt default run, whatever the twips twin said
    expect(r.format?.indentFirstLine).toBe(480)
    expect(r.format?.spaceAfter).toBe(240)
  })
})
