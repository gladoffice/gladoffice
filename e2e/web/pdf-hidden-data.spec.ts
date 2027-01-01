// SPDX-License-Identifier: Apache-2.0
// Protect › Remove hidden data, from the ribbon to the saved file (docs/spec/editors/pdf.md,
// Remove hidden data). The file is read without our own PDF code.
import { expect, test } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { constants, deflateSync, inflateSync } from 'node:zlib'
import { buildClassicPdf, streamBody } from '../../apps/pdf/tests/engine/text/pdfFixtures'
import { fallbackFileApis } from './helpers'
import { independentlyReadPdfText, openPdf } from './pdf-helpers'

const PLANTED = [
  'ATTACHSECRET',
  'AUTHORSECRET',
  'FIELDSECRET',
  'LAYERSECRET',
  'NOTESECRET',
  'PERSONSECRET',
  'SCRIPTSECRET',
  'TITLESECRET',
  'XMPSECRET',
]

/** the planted words in the file's bytes and in each of its streams, unpacked */
function plantedIn(bytes: Uint8Array): string[] {
  const file = Buffer.from(bytes)
  const parts = [file.toString('latin1')]
  for (const { index, 0: start } of parts[0].matchAll(/stream\r?\n/g)) {
    try {
      const packed = file.subarray(index + start.length)
      parts.push(inflateSync(packed, { finishFlush: constants.Z_SYNC_FLUSH }).toString('latin1'))
    } catch {
      // not a Flate stream: its bytes were read above
    }
  }
  return PLANTED.filter((word) => parts.some((part) => part.includes(word)))
}

function plantedPdf(): Uint8Array {
  const font = '/Resources << /Font << /F1 5 0 R >>'
  const attachment = deflateSync('ATTACHSECRET').toString('latin1')
  const bodies = [
    '<< /Type /Catalog /Pages 2 0 R /Metadata 6 0 R /Names << /EmbeddedFiles << /Names [(s.txt) 8 0 R] >> /JavaScript << /Names [(j) 10 0 R] >> >> /AcroForm << /Fields [12 0 R] /DA (/F1 12 Tf 0 g) >> /OCProperties << /OCGs [14 0 R] /D << /Order [14 0 R] /ON [14 0 R] >> >> >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Contents 4 0 R /Annots [11 0 R 12 0 R] ${font} /Properties << /L 14 0 R >> >> >>`,
    streamBody(
      '',
      'BT /F1 18 Tf 40 240 Td (Public text) Tj ET /OC /L BDC BT /F1 18 Tf 40 200 Td (On a layer) Tj ET EMC',
    ),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    streamBody(
      '/Type /Metadata /Subtype /XML',
      '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator><rdf:Seq><rdf:li>XMPSECRET</rdf:li></rdf:Seq></dc:creator></rdf:Description></rdf:RDF></x:xmpmeta>',
    ),
    '<< /Title (TITLESECRET) /Author (AUTHORSECRET) >>',
    '<< /Type /Filespec /F (s.txt) /UF (s.txt) /EF << /F 9 0 R >> >>',
    streamBody('/Type /EmbeddedFile /Filter /FlateDecode', attachment),
    '<< /S /JavaScript /JS (var note = "SCRIPTSECRET") >>',
    '<< /Type /Annot /Subtype /Text /Rect [300 240 320 260] /Contents (NOTESECRET) /T (PERSONSECRET) >>',
    '<< /Type /Annot /Subtype /Widget /FT /Tx /T (FIELDSECRET) /V (Shown value) /DA (/F1 12 Tf 0 g) /Rect [40 140 240 160] /F 4 /P 3 0 R /AP << /N 13 0 R >> >>',
    streamBody(
      `/Type /XObject /Subtype /Form /BBox [0 0 200 20] ${font} >>`,
      '/Tx BMC BT /F1 12 Tf 2 5 Td (Shown value) Tj ET EMC',
    ),
    '<< /Type /OCG /Name (LAYERSECRET) >>',
  ]
  const pdf = buildClassicPdf(
    bodies.map((body, i) => ({ num: i + 1, body })),
    1,
  )
  // the trailer comes after every offset the file counts
  const text = Buffer.from(pdf).toString('latin1')
  return Buffer.from(text.replace('/Root 1 0 R /ID', '/Root 1 0 R /Info 7 0 R /ID'), 'latin1')
}

test('Remove hidden data leaves none of it in the saved file', async ({ page }, info) => {
  const source = plantedPdf()
  expect(plantedIn(source)).toEqual(PLANTED)
  const path = info.outputPath('planted.pdf')
  writeFileSync(path, source)

  await fallbackFileApis(page)
  await page.goto('/')
  const frame = await openPdf(page, path)
  await frame.getByTestId('tab-protect').click()
  await frame.getByTestId('protect-hidden-data').click()
  const dialog = frame.getByTestId('hidden-data-dialog')
  // the list shows once the clean copy is made, in the PDFium worker
  await expect(dialog.locator('[data-category]').first()).toBeVisible({ timeout: 60_000 })
  await expect(dialog).toHaveCount(1)
  await frame.getByTestId('hidden-data-submit').click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.tab[aria-selected="true"]')).toHaveClass(/is-dirty/)

  const download = page.waitForEvent('download')
  await frame.locator('body').press('ControlOrMeta+s')
  const saved = info.outputPath('saved.pdf')
  await (await download).saveAs(saved)
  const bytes = readFileSync(saved)
  expect(plantedIn(bytes)).toEqual([])
  // what the page shows stays
  const text = await independentlyReadPdfText(bytes)
  for (const shown of ['Public text', 'On a layer', 'Shown value']) expect(text).toContain(shown)
})
