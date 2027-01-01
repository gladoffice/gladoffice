// SPDX-License-Identifier: Apache-2.0
import type { HfImage } from '@gladoffice/docx-engine'
import { hashStr } from './page-repeat-header'

/** Identity and place of a page's floating drawings, for widget keys. Only the ends of the data are
 *  hashed: enough to tell pictures apart without megabytes of base64 a page a rebuild. */
export const hfFloatKey = (imgs: HfImage[]): string =>
  imgs
    .map(
      (f) =>
        `${f.dataUrl.length}:${hashStr(f.dataUrl.slice(0, 1024) + f.dataUrl.slice(-1024))}:${f.posXPx ?? f.posH ?? ''}:${f.posYPx ?? f.posV ?? ''}:${f.posHRel ?? ''}${f.posVRel ?? ''}:${f.widthPx ?? ''}x${f.heightPx ?? ''}${f.washout ? ':w' : ''}${f.rotationDeg ? `:r${f.rotationDeg}` : ''}${f.wordArt ? `:t${f.wordArt.text}` : ''}`,
    )
    .join('|')
