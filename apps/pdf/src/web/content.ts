// SPDX-License-Identifier: Apache-2.0
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
  StandardFonts,
  degrees,
  rgb,
} from 'pdf-lib'
import type { AnnotDeleteInput, SavePdfRequest, TextInsertInput } from '../shared/ipc'

function fontName(insert: Pick<TextInsertInput, 'font' | 'bold' | 'italic'>): StandardFonts {
  const family =
    insert.font === 'times' ? 'TimesRoman' : insert.font === 'courier' ? 'Courier' : 'Helvetica'
  const variants = {
    TimesRoman: [
      StandardFonts.TimesRoman,
      StandardFonts.TimesRomanBold,
      StandardFonts.TimesRomanItalic,
      StandardFonts.TimesRomanBoldItalic,
    ],
    Courier: [
      StandardFonts.Courier,
      StandardFonts.CourierBold,
      StandardFonts.CourierOblique,
      StandardFonts.CourierBoldOblique,
    ],
    Helvetica: [
      StandardFonts.Helvetica,
      StandardFonts.HelveticaBold,
      StandardFonts.HelveticaOblique,
      StandardFonts.HelveticaBoldOblique,
    ],
  }
  return variants[family][(insert.bold ? 1 : 0) + (insert.italic ? 2 : 0)]!
}
export async function canDrawBrowserText(
  text: string,
  font?: string,
  bold?: boolean,
  italic?: boolean,
): Promise<boolean> {
  const doc = await PDFDocument.create()
  const embedded = await doc.embedFont(fontName({ font, bold, italic }))
  try {
    embedded.encodeText(text.replace(/\r?\n/g, ''))
    return true
  } catch {
    return false
  }
}
/** Inserts genuine searchable PDF text and image objects. Existing content is preserved. */
export async function applyBrowserContent(
  doc: PDFDocument,
  request: SavePdfRequest,
): Promise<void> {
  for (const insert of request.textInserts ?? []) {
    if (insert.rotate)
      throw new Error('Text insertion on rotated PDF pages is unavailable. No bytes were changed.')
    const page = doc.getPage(insert.pageIndex)
    const font = await doc.embedFont(fontName(insert))
    const lines = insert.text.replace(/\r\n/g, '\n').split('\n')
    for (let index = 0; index < lines.length; index++) {
      const text = lines[index]!
      try {
        font.encodeText(text)
      } catch {
        throw new Error(
          'This text needs an embedded font not available in the browser build. Use a visual text stamp for unsupported characters.',
        )
      }
      page.drawText(text, {
        x: insert.origin[0] + (insert.lineXOffsets?.[index] ?? 0),
        y: insert.origin[1] - index * (insert.lineLeading ?? insert.fontSize * 1.2),
        size: insert.fontSize,
        font,
        color: rgb(...(insert.color.map((c) => c / 255) as [number, number, number])),
        rotate: degrees(0),
      })
    }
  }
  for (const edit of request.imageEdits ?? []) {
    if (edit.kind !== 'insertImage')
      throw new Error('Existing image editing is unavailable in this browser build.')
    const image = await doc.embedPng(edit.image)
    doc
      .getPage(edit.pageIndex)
      .drawImage(image, {
        x: edit.rect[0],
        y: edit.rect[1],
        width: edit.rect[2] - edit.rect[0],
        height: edit.rect[3] - edit.rect[1],
      })
  }
}
/** Match complete annotation identity before deletion. Never use object number alone. */
export function removeBrowserAnnotations(doc: PDFDocument, deletions: AnnotDeleteInput[]): void {
  const names = {
    highlight: 'Highlight',
    underline: 'Underline',
    strikeout: 'StrikeOut',
    note: 'Text',
  }
  for (const deletion of deletions) {
    const page = doc.getPage(deletion.pageIndex)
    const annotations = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray)
    if (!annotations)
      throw new Error('The annotation to delete no longer exists. Reopen the PDF before retrying.')
    const matches: number[] = []
    for (let index = 0; index < annotations.size(); index++) {
      const raw = annotations.get(index)
      const dict = doc.context.lookupMaybe(raw, PDFDict)
      if (
        !dict ||
        dict.lookupMaybe(PDFName.of('Subtype'), PDFName)?.asString() !==
          `/${names[deletion.subtype]}`
      )
        continue
      const rect = dict.lookupMaybe(PDFName.of('Rect'), PDFArray)
      if (
        !rect ||
        rect.size() !== 4 ||
        deletion.rect.some((v, i) => Math.abs(v - rect.lookup(i, PDFNumber).asNumber()) > 2)
      )
        continue
      if (deletion.subtype === 'note') {
        const content = dict.get(PDFName.of('Contents'))
        const text =
          content instanceof PDFString || content instanceof PDFHexString
            ? content.decodeText()
            : ''
        if (text !== deletion.contents) continue
      }
      if (raw instanceof PDFRef && raw.objectNumber === deletion.objNum) {
        matches.unshift(index)
        break
      }
      matches.push(index)
    }
    if (!matches.length)
      throw new Error(
        'The annotation changed and could not be safely deleted. No bytes were changed.',
      )
    if (matches.length > 1)
      throw new Error('More than one annotation matched. No bytes were changed.')
    annotations.remove(matches[0]!)
  }
}
