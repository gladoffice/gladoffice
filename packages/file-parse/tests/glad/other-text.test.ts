// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { docxToText } from '../../src/docx'

async function read(body: string, parts: Record<string, string> = {}): Promise<string> {
  const zip = new JSZip()
  zip.file('word/document.xml', `<w:document><w:body>${body}</w:body></w:document>`)
  for (const [path, xml] of Object.entries(parts)) zip.file(path, xml)
  return docxToText(await zip.generateAsync({ type: 'uint8array' }))
}
const fixture = (name: string) =>
  docxToText(readFileSync(new URL(`../../../../fixtures/docs/${name}.docx`, import.meta.url)))
const rels = (id: string, target: string) => ({
  'word/_rels/document.xml.rels': `<Relationships><Relationship Id="${id}" Type="x" Target="${target}"/></Relationships>`,
})

describe('Word text outside w:t', () => {
  it("marks a note apart from the figure before it, and the note's text with the same mark", async () => {
    const text = await fixture('12-footnotes-endnotes')
    expect(text).toContain('rate dropped to 0.41[3]. Agency')
    expect(text).toContain('\n[3] See Group Reporting Manual')
    expect(text).toContain('described in the endnotes[i]. Currency')
    expect(text).toContain('\n[i] Methodology: plant')
  })

  it("reads a form's check boxes, old and new", async () => {
    const text = await fixture('29-content-controls-forms')
    expect(text).toContain('\nBadge returned: ☒   Car park: ☐\n')
    expect(text).toContain('☒ Received   ☐ PPE issued')
  })

  it('reads a fraction, a sum and a matrix as LaTeX', async () => {
    const text = await fixture('16-equations')
    expect(text).toContain('$x = \\frac{-b\\pm \\sqrt{b^2 - 4ac}}{2a}$')
    expect(text).toContain('$\\sum_{n = 0}^\\infty \\frac{x^n}{n!} = e^x$')
    expect(text).toContain('\\begin{bmatrix}1 & 0 & 2 \\\\ -1 & 3 & 1')
  })

  it('a check box switched off by its value is empty, one without a state too', async () => {
    const box = (inner: string) =>
      `<w:p><w:r><w:fldChar><w:ffData><w:checkBox>${inner}</w:checkBox></w:ffData></w:fldChar></w:r></w:p>`
    expect(
      await read(
        box('<w:default w:val="1"/>') +
          box('<w:default w:val="1"/><w:checked w:val="0"/>') +
          box('<w:sizeAuto/>'),
      ),
    ).toBe('☒\n☐\n☐')
  })

  it('reads an equation where it stands in the line', async () => {
    expect(
      await read(
        '<w:p><w:r><w:t>Area </w:t></w:r><m:oMath><m:r><m:t>A=</m:t></m:r><m:sSup><m:e><m:r><m:t>πr</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup></m:oMath><w:r><w:t>, done</w:t></w:r></w:p>',
      ),
    ).toBe('Area $A = {\\pi r}^2$, done')
  })

  it('reads a symbol as the character its font draws, hidden and deleted ones not at all', async () => {
    const sym = '<w:sym w:font="Wingdings" w:char="F0FC"/>'
    expect(
      await read(
        `<w:p><w:r>${sym}</w:r><w:r><w:rPr><w:vanish/></w:rPr>${sym}</w:r><w:del><w:r>${sym}</w:r></w:del><w:r><w:t> yes</w:t></w:r></w:p>`,
      ),
    ).toBe('✓ yes')
  })

  it("reads a form dropdown's chosen entry", async () => {
    expect(
      await read(
        '<w:p><w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:ddList><w:result w:val="1"/><w:listEntry w:val="Red"/><w:listEntry w:val="Blue &amp; grey"/></w:ddList></w:ffData></w:fldChar></w:r></w:p>',
      ),
    ).toBe('Blue & grey')
  })

  it('reads WordArt and the numbers of notes', async () => {
    expect(
      await read(
        '<w:p><w:r><w:pict><v:shape><v:textpath style="x" string="Big &quot;sale&quot;"/></v:shape></w:pict></w:r></w:p>' +
          '<w:p><w:r><w:t>One</w:t></w:r><w:r><w:footnoteReference w:id="5"/></w:r><w:r><w:t>, two</w:t></w:r><w:r><w:footnoteReference w:id="7"/></w:r></w:p>',
      ),
    ).toBe('Big "sale"\nOne[1], two[2]')
  })

  it("reads a chart's own title, not its axis titles", async () => {
    const title = (text: string) =>
      `<c:title><c:tx><c:rich><a:p><a:r><a:t>${text}</a:t></a:r></a:p></c:rich></c:tx></c:title>`
    expect(
      await read('<w:p><w:r><w:drawing><c:chart r:id="rId4"/></w:drawing></w:r></w:p>', {
        ...rels('rId4', 'charts/chart1.xml'),
        'word/charts/chart1.xml': `<c:chart>${title('Sales')}<c:plotArea>${title('Year')}</c:plotArea></c:chart>`,
      }),
    ).toBe('Sales')
  })

  it('reads the texts of SmartArt, a line for each paragraph', async () => {
    const point = (text: string, type = '') =>
      `<dgm:pt modelId="${text}"${type && ` type="${type}"`}><dgm:t><a:p><a:r><a:t>${text}</a:t></a:r></a:p></dgm:t></dgm:pt>`
    expect(
      await read(
        '<w:p><w:r><w:drawing><dgm:relIds r:dm="rId5" r:lo="rId6"/></w:drawing></w:r></w:p>',
        {
          ...rels('rId5', 'diagrams/data1.xml'),
          'word/diagrams/data1.xml': `<dgm:ptLst>${point('Plan')}${point('x', 'pres')}${point('Build</a:t></a:r></a:p><a:p><a:r><a:t>Test')}</dgm:ptLst>`,
        },
      ),
    ).toBe('Plan\nBuild\nTest')
  })
})
