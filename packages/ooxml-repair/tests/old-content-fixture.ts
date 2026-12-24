// SPDX-License-Identifier: Apache-2.0
// A package as Office leaves it: a thumbnail of the first page, the titles and links of the
// content in app.xml and, in a workbook, the folder it was saved in.
import { strFromU8, strToU8, unzipSync } from 'fflate'
import { zip } from './hidden-fixtures'

const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail'
const VT = 'http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes'
const ABS_PATH =
  '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice Requires="x15"><x15ac:absPath url="C:\\Users\\jane.doe\\Clients\\Smith v Jones\\" xmlns:x15ac="http://schemas.microsoft.com/office/spreadsheetml/2010/11/ac"/></mc:Choice></mc:AlternateContent>'

/** `bytes` (with an app.xml its relationships name) holding `OLD-…` content */
export function withOldContent(bytes: Uint8Array): Uint8Array {
  const files = unzipSync(bytes)
  const edit = (name: string, change: (xml: string) => string) => {
    if (files[name]) files[name] = strToU8(change(strFromU8(files[name])))
  }
  files['docProps/thumbnail.jpeg'] = strToU8('OLD-THUMBNAIL')
  edit('_rels/.rels', (xml) =>
    xml.replace(
      '</Relationships>',
      `<Relationship Id="rIdOld" Type="${RELS}" Target="docProps/thumbnail.jpeg"/></Relationships>`,
    ),
  )
  edit('[Content_Types].xml', (xml) =>
    xml.includes('Extension="jpeg"')
      ? xml
      : xml.replace('</Types>', '<Default Extension="jpeg" ContentType="image/jpeg"/></Types>'),
  )
  edit('docProps/app.xml', (xml) =>
    xml
      .replace(/<(HeadingPairs|TitlesOfParts|HLinks)>.*?<\/\1>/gs, '')
      .replace(
        /<\/(?:\w+:)?Properties>/,
        (end) =>
          `<HeadingPairs><vt:vector xmlns:vt="${VT}" size="2" baseType="variant"><vt:variant><vt:lpstr>Titles</vt:lpstr></vt:variant><vt:variant><vt:i4>1</vt:i4></vt:variant></vt:vector></HeadingPairs><TitlesOfParts><vt:vector xmlns:vt="${VT}" size="1" baseType="lpstr"><vt:lpstr>OLD-TITLE</vt:lpstr></vt:vector></TitlesOfParts><HLinks><vt:vector xmlns:vt="${VT}" size="1" baseType="variant"><vt:variant><vt:lpwstr>https://OLD-LINK.example/</vt:lpwstr></vt:variant></vt:vector></HLinks>${end}`,
      ),
  )
  edit('xl/workbook.xml', (xml) => xml.replace(/<(bookViews|sheets)>/, (tag) => ABS_PATH + tag))
  return zip(files)
}
