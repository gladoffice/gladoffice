// SPDX-License-Identifier: Apache-2.0
import * as CFB from 'cfb'
import { isCompoundFile } from '@gladoffice/platform/compound-file'
import { xmlTags, attributeValue } from '@gladoffice/platform/xml-tag'
import { u16, u32 } from '@gladoffice/platform/zip-names'
import { readPartBytes, readZipDirectory } from '../limits'

export function legacySheetLoss(bytes: Uint8Array): string[] {
  const lost = new Set<string>()
  if (isCompoundFile(bytes)) {
    const file = CFB.read(bytes, { type: 'array' })
    const stream = (CFB.find(file, '/Workbook') ?? CFB.find(file, '/Book')!).content
    const data = stream instanceof Uint8Array ? stream : Uint8Array.from(stream)
    for (let i = 0; i + 4 <= data.length;) {
      const id = u16(data, i),
        size = u16(data, i + 2)
      if (id === 0x1c) lost.add('notes')
      if (id === 0x1b8) lost.add('links')
      if (size && (id === 20 || id === 21) && u16(data, i + 4))
        lost.add(id === 20 ? 'headers' : 'footers')
      i += 4 + size
    }
    return [...lost]
  }
  for (const entry of readZipDirectory(bytes)?.entries ?? []) {
    const name = entry.name
    if (/^xl\/worksheets\/[^/]+\.bin$/i.test(name)) {
      const data = readPartBytes(bytes, entry)
      let i = 0
      function field() {
        let n = 0
        for (let shift = 0; shift < 28; shift += 7) {
          const byte = data[i++]!
          n |= (byte & 127) << shift
          if (byte < 128) break
        }
        return n
      }
      while (i < data.length) {
        const id = field(),
          size = field()
        if (id === 0x1ee) lost.add('links')
        // BrtBeginHeaderFooter stores six nullable strings, odd, even and first page.
        if (id === 0x1df) {
          let at = i + 2
          for (let j = 0; j < 6; j++) {
            const length = u32(data, at)
            if (length && length !== 0xffffffff) lost.add(j % 2 ? 'footers' : 'headers')
            at += 4 + (length === 0xffffffff ? 0 : 2 * length)
          }
        }
        i += size
      }
    } else if (/^xl\/(drawings|worksheets)\/_rels\/.*\.rels$/i.test(name)) {
      for (const tag of xmlTags(readPartBytes(bytes, entry).toString())) {
        const type = attributeValue(tag, 'Type')?.split('/').pop()
        if (type === 'image') lost.add('pictures')
        if (type === 'comments' || type === 'threadedComment') lost.add('notes')
        if (type === 'hyperlink') lost.add('links')
      }
    } else if (name === 'content.xml' || name === 'styles.xml') {
      const xml = readPartBytes(bytes, entry).toString()
      if (!/:(annotation|image|a)\b/.test(xml)) continue
      for (const tag of xmlTags(xml)) {
        if (tag.local === 'annotation' && tag.namespace?.endsWith(':office:1.0')) lost.add('notes')
        if (tag.local === 'image' && tag.namespace?.endsWith(':drawing:1.0')) lost.add('pictures')
        if (tag.local === 'a' && attributeValue(tag, 'xlink:href')) lost.add('links')
      }
    }
  }
  return [...lost]
}
