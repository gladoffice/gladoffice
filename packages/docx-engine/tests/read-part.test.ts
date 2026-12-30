// SPDX-License-Identifier: Apache-2.0
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { docxPartBase64 } from '../src/index'

it('docxPartBase64 finds a part whose name is not ASCII, such as a chart workbook of a Chinese Word', async () => {
  const path = 'word/embeddings/Microsoft_Excel_工作表.xlsx'
  const zip = new JSZip()
  zip.file(path, 'workbook')
  const docx = await zip.generateAsync({ type: 'uint8array' })
  expect(await docxPartBase64(docx, path)).toBe(btoa('workbook'))
  expect(await docxPartBase64(docx, 'word/embeddings/other.xlsx')).toBeNull()
})
