// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { fixture } from './helpers/agent-controller-fixture'
import { SIX, type Opened } from './helpers/sections'

it.each<[string, (opened: Opened) => void]>([
  [
    SIX,
    ({ stores }) =>
      expect(stores.read().pageSetup!.list()[1]).toMatchObject({
        orientation: 'landscape',
        width: 16838,
        margins: { top: 1080 },
      }),
  ],
  [
    '10-columns.docx',
    ({ stores }) =>
      expect(stores.read().pageSetup!.list()[3]!.columns).toEqual({ count: 3, spacing: 360 }),
  ],
  [
    '11-headers-footers.docx',
    ({ stores }) => {
      const model = stores.read()
      expect(model.pageSetup!.list().map((s) => s.titlePg)).toEqual([true, false])
      expect(model.headerFooter!.read()).toMatchObject({ evenOddHf: true, titlePg: false })
    },
  ],
  [
    '21-page-borders-watermark.docx',
    ({ controller, stores }) => {
      expect(stores.read().pageSetup!.list()[0]!.pageBorder).toBe(true)
      expect(controller.watermark).toBe('DRAFT')
    },
  ],
  [
    '01-styles-headings.docx',
    ({ stores }) =>
      expect(stores.read().extras!.styles!.list()).toContainEqual(
        expect.objectContaining({ styleId: 'IntenseQuote', name: 'Intense Quote' }),
      ),
  ],
])('reads saved settings from %s', async (name, check) => check(await fixture(name)))

it('reads line and note numbers and the document language', async () => {
  const parts = unzipSync(
    readFileSync(join(import.meta.dirname, '../../../fixtures/docs/12-footnotes-endnotes.docx')),
  )
  const doc = 'word/document.xml',
    styles = 'word/styles.xml'
  parts[doc] = strToU8(
    strFromU8(parts[doc]!)
      .replace('<w:pgSz', '<w:footnotePr><w:numStart w:val="7"/></w:footnotePr><w:pgSz')
      .replace('<w:pgNumType', '<w:lnNumType w:countBy="5"/><w:pgNumType'),
  )
  parts[styles] = strToU8(
    strFromU8(parts[styles]!).replace('</w:rPr>', '<w:lang w:val="fr-FR"/></w:rPr>'),
  )
  const { controller, stores } = await fixture(zipSync(parts))
  expect(controller.noteNo('footnote', '1', 0)).toBe(7)
  expect(controller.sections[0]!.settings.lineNumbers!.countBy).toBe(5)
  expect(stores.read().extras!.styles!.lang).toBe('fr-FR')
})
