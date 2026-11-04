// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { parseDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { docStyleCss } from '../src/renderer/doc-style-css'
import { cssFontFamily } from '@gladoffice/docs-core/line-metrics'

;(globalThis as { CSS?: unknown }).CSS ??= { escape: (s: string) => s }

it.each(['simple.docx', 'fixture-simple.docx'])(
  "renders %s with Word's 12pt absent-run defaults",
  async (name) => {
    const parsed = await parseDocx(
      readFileSync(path.join(__dirname, 'pagination-corpus/docx', name)),
    )
    const css = docStyleCss(parsed)
    expect(css).toContain('font-size:12pt')
    expect(css).toContain('--hf-default-fs:12pt')
    expect(css).toContain('Aptos GO')
    expect(css).toContain(`--doc-east-asian-font:${cssFontFamily('DengXian')}`)
    expect(css.split('\n').find((l) => l.includes('[data-style="Heading1"]'))).toContain(
      'font-size:16pt',
    )
  },
)

it('explicit sizes override absent-run defaults at every level', async () => {
  const parsed = await parseDocx(
    await buildDocx({
      bodyXml:
        '<w:p><w:r><w:rPr><w:rStyle w:val="Small"/><w:sz w:val="18"/></w:rPr><w:t>Text</w:t></w:r></w:p>',
      stylesXml:
        '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:rPr><w:sz w:val="26"/></w:rPr></w:style>' +
        '<w:style w:type="character" w:styleId="Small"><w:rPr><w:sz w:val="16"/></w:rPr></w:style></w:styles>',
    }),
  )
  expect(parsed.docDefaults?.sizeHalfPoints).toBe(24)
  const css = docStyleCss(parsed)
  expect(css).toContain('font-size:13pt')
  expect(css.split('\n').find((l) => l.includes('[data-style="Small"]'))).toContain('font-size:8pt')
  expect(parsed.blocks[0].runs![0].sizeHalfPoints).toBe(18)
})

it('present empty run defaults keep the 10pt fallback', async () => {
  const parsed = await parseDocx(
    await buildDocx({
      bodyXml: '<w:p><w:r><w:t>Text</w:t></w:r></w:p>',
      stylesXml:
        '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr/></w:rPrDefault></w:docDefaults></w:styles>',
    }),
  )
  expect(parsed.docDefaults?.sizeHalfPoints).toBeUndefined()
  expect(docStyleCss(parsed)).toContain('font-size:10pt')
})

it('absent run properties use Word defaults without changing paragraph defaults', async () => {
  const parsed = await parseDocx(
    await buildDocx({
      bodyXml: '<w:p><w:r><w:t>Text</w:t></w:r></w:p>',
      stylesXml:
        '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:pPrDefault><w:pPr><w:spacing w:after="0"/></w:pPr></w:pPrDefault></w:docDefaults></w:styles>',
    }),
  )
  expect(parsed.docDefaults).toMatchObject({
    sizeHalfPoints: 24,
    asciiFont: 'Aptos',
    eastAsiaFont: 'DengXian',
    spaceAfterTwips: 0,
  })
  expect(parsed.docDefaults?.lineRawTwips).toBeUndefined()
})

describe('heading style without w:sz', () => {
  it('is body-sized, not the built-in 16pt heading size', async () => {
    const css = docStyleCss(
      await parseDocx(
        await buildDocx({
          bodyXml: '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>T</w:t></w:r></w:p>',
          extraStylesXml:
            '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/>' +
            '<w:basedOn w:val="Normal"/><w:rPr><w:b/></w:rPr></w:style>' +
            '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/>' +
            '<w:basedOn w:val="Normal"/><w:rPr><w:sz w:val="28"/></w:rPr></w:style>',
        }),
      ),
    )
    const rule = (id: string) => css.split('\n').find((l) => l.includes(`[data-style="${id}"]`))
    expect(rule('Heading1')).toContain('font-size:inherit')
    expect(rule('Heading2')).toContain('font-size:14pt')
  })
})
