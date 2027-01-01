// SPDX-License-Identifier: Apache-2.0
// Trace image › Keep text as text (docs/spec/svg-editor.md, Trace image): the picture's text lifted
// out by the Image editor's Recognize text core, loaded with the recognizer on first use.
import { ocrLanguagesWith } from '@gladoffice/i18n/ocr-languages'
import { keptText, type KeptText } from '@gladoffice/trace-wasm'
import type { TraceClient } from '@gladoffice/trace-wasm/client'

/**
 * The text of `picture` that our fonts can stand for. `client` decodes it, at High quality's
 * size, and must open the ground (or the picture again) afterwards.
 */
export const keepText = (
  client: Pick<TraceClient, 'open' | 'request'>,
  picture: Blob,
  language: string,
  signal: AbortSignal,
  progress: (share: number) => void = () => {},
): Promise<KeptText<Blob>> =>
  keptText(async () => {
    const [{ liftText }, { encodePng, recognize }] = await Promise.all([
      import('@gladoffice/image-editor/ocr-lift'),
      import('@gladoffice/image-editor/ocr-engine'),
    ])
    await client.open(picture, 'high')
    const { rgba } = await client.request<'pixels'>({ type: 'pixels' })
    const lifted = await liftText(rgba, {
      read: (pixels) => recognize(pixels, ocrLanguagesWith(language), signal, progress),
      language,
      signal,
      progress,
    })
    if (!lifted) return null
    const png = (await encodePng(lifted.ground)) as Uint8Array<ArrayBuffer>
    signal.throwIfAborted()
    return { texts: lifted.texts, ground: new Blob([png], { type: 'image/png' }), size: rgba }
  }, signal)
