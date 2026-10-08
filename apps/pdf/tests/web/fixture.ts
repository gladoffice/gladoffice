// SPDX-License-Identifier: Apache-2.0
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { platform, type EditorHandle, type OfficeFile } from '@gladoffice/platform'
import { mountEditor } from '../../src/web/index'

declare global {
  interface Window {
    testReady: Promise<void>
    testHandle: EditorHandle
    testSave(): Promise<number[]>
    testReopen(): Promise<void>
    testDirty: boolean
    testDirtyGeneration: number
  }
}
let file: OfficeFile
window.testDirtyGeneration = 0
window.testReady = (async () => {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595, 842])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  page.drawText('GladOffice browser PDF fixture', { x: 50, y: 740, size: 20, font })
  const name = doc.getForm().createTextField('Reviewer')
  name.addToPage(page, { x: 50, y: 600, width: 200, height: 30 })
  file = {
    id: 'browser-pdf-test',
    name: 'browser-fixture.pdf',
    bytes: await doc.save(),
    mimeType: 'application/pdf',
    lastModified: Date.now(),
  }
  const mount = async () => {
    window.testHandle = await mountEditor(document.getElementById('editor')!, {
      file,
      platform,
      lang: 'en',
      onDirty: (dirty) => {
        window.testDirty = dirty
        if (dirty) window.testDirtyGeneration += 1
      },
      onTitle: (title) => {
        document.title = title
      },
    })
  }
  await mount()
  window.testSave = async () => {
    file = await window.testHandle.save()
    return [...file.bytes]
  }
  window.testReopen = async () => {
    file = await window.testHandle.save()
    window.testHandle.dispose()
    await mount()
  }
})()
