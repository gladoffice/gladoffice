// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { repoRoot } from './helpers'

export const PRESENTATION =
  'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml'

/** A blank presentation with another main content type, and with `extra` parts (its macros). */
export function pptxVariant(mainType: string, extra: Record<string, Uint8Array> = {}): Uint8Array {
  const parts = unzipSync(
    new Uint8Array(readFileSync(resolve(repoRoot, 'fixtures/blank/blank.pptx'))),
  )
  let types = strFromU8(parts['[Content_Types].xml']!).replace(PRESENTATION, mainType)
  if (extra['ppt/vbaProject.bin']) {
    types = types.replace(
      '</Types>',
      '<Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/></Types>',
    )
    const rels = 'ppt/_rels/presentation.xml.rels'
    parts[rels] = strToU8(
      strFromU8(parts[rels]!).replace(
        '</Relationships>',
        '<Relationship Id="rIdVba" Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" Target="vbaProject.bin"/></Relationships>',
      ),
    )
  }
  parts['[Content_Types].xml'] = strToU8(types)
  return zipSync({ ...parts, ...extra })
}
