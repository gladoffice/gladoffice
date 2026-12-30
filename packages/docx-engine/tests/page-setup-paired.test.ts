// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { parseDocx, readSections, saveDocx } from '../src/index'
import { buildDocx } from './helpers/build-docx'

it('editing margins preserves paired page settings on reopen', async () => {
  const parsed = await parseDocx(
    await buildDocx({
      bodyXml: '<w:p/>',
      sectPrXml:
        '<w:sectPr><w:pgSz w:w="15000" w:h="11000" w:orient="landscape"></w:pgSz>' +
        '<w:pgMar w:left="900" w:right="800" w:top="700" w:bottom="600"></w:pgMar></w:sectPr>',
    }),
  )
  const section = { ...readSections(parsed)[0]!.settings, marginBottom: 1200 }
  const bytes = await saveDocx(parsed, [{ kind: 'original', docxIndex: 0 }], { section })
  const [saved] = readSections(await parseDocx(bytes))
  expect(saved!.settings).toMatchObject({
    pageWidth: 15000,
    pageHeight: 11000,
    orientation: 'landscape',
    marginLeft: 900,
    marginBottom: 1200,
  })
  expect(saved!.sectPrXml.match(/<w:pgMar\b/g)).toHaveLength(1)
})
