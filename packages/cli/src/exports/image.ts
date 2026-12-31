// SPDX-License-Identifier: Apache-2.0
// The image area's headless exports (exports/types.ts): loaded on first use. A picture
// written in another format by the same code as `image apply --out` (formats/image-file.ts).
import { pictureBrowser } from '../formats/image-browser'
import {
  deepPicture,
  encodePicture,
  loadPicture,
  lossesTo,
  qualityStart,
  savedAs,
  saveFlags,
  warnLosses,
  WRITES,
} from '../formats/image-file'
import { CliError, EXIT } from '../result'
import type { ExportCall, Produced } from './types'

export async function produce(call: ExportCall): Promise<Produced> {
  const target = WRITES[call.to]
  if (!target)
    throw new CliError(EXIT.usage, `cannot export .${call.from} to .${call.to}`, undefined, {
      reason: 'unsupported',
    })
  const flags = saveFlags(call.args, target)
  const browser = pictureBrowser(call.ctx.env)
  try {
    const picture = await loadPicture(call.input, browser, call.ctx)
    const { doc, format, bytes: source, undrawn } = picture
    const deep = await deepPicture(doc, target, flags, source)
    const loses = lossesTo(picture.loses, deep)
    warnLosses(call.ctx, call.input, target === 'psd' ? loses : [...loses, ...undrawn])
    const bytes = await encodePicture(doc, target, flags, browser, source, deep)
    return {
      bytes,
      detail: {
        from: format,
        width: doc.width,
        height: doc.height,
        layers: doc.layers.length,
        saved: { ...savedAs(target, flags, await qualityStart()), ...(deep ? { bits: 16 } : {}) },
      },
    }
  } finally {
    await browser.close()
  }
}
