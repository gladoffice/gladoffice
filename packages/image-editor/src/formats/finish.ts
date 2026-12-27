// SPDX-License-Identifier: Apache-2.0
// The last step of a Save (docs/spec/image-editor.md, Formats › Info, What a file holds beside
// the picture), in the formats worker: the opened file's EXIF, XMP and profile go into the
// encoded picture, and a PNG takes the Info, the opened PNG's text chunks and the paper.
import type { ImageInfo } from '../agent/info'
import type { PaperId } from '../brush/ids'
import { carried, withOwnParts, type OwnParts } from './carry'
import { PngTextError, withPngInfo, withPngPaper } from './png-info'

export interface Finish {
  bytes: Uint8Array
  /** the file the picture was opened from */
  source?: Uint8Array | undefined
  info?: ImageInfo | undefined
  paper: PaperId
  /** `PictureDoc.moved` */
  moved?: boolean
  /** `bytes` is a recovery copy's PSD, which takes these (codec.ts, recoveryBytes) and no more */
  own?: OwnParts<Uint8ClampedArray> | undefined
}

/** the finished file, or the damaged text chunk of `source` that refuses the save */
export function finish({
  bytes,
  source,
  info,
  paper,
  moved,
  own,
}: Finish): { bytes: Uint8Array } | { damaged: string; message: string } {
  if (own) return { bytes: withOwnParts(bytes, own) }
  const out = source ? carried(bytes, source, false, moved) : bytes
  // a PNG by its bytes
  if (out[0] !== 0x89) return { bytes: out }
  try {
    return { bytes: withPngPaper(withPngInfo(out, info, source, moved), paper) }
  } catch (error) {
    if (!(error instanceof PngTextError)) throw error
    return { damaged: error.keyword ?? error.chunk, message: error.message }
  }
}
