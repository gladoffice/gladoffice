// SPDX-License-Identifier: Apache-2.0
// Trace image › Keep text as text (docs/spec/svg-editor.md, Trace image): the picture's text lifted
// out by the Image editor's Recognize text core, loaded with the recognizer on first use.
import { ocrLanguagesWith } from '@gladoffice/i18n/ocr-languages'
import type { TracedText } from '@gladoffice/trace-wasm'
import type { TraceClient } from '@gladoffice/trace-wasm/client'

export interface KeptText {
  /** the picture without the kept text, to trace */
  ground: Blob
  texts: TracedText[]
  /** the ground's, which the texts are measured in */
  width: number
}

/**
 * The text of `picture` that a font of ours can stand for, or null. `client` decodes it, at High
 * quality's size, and must open the ground (or the picture again) afterwards.
 */
export async function keepText(
  client: Pick<TraceClient, 'open' | 'request'>,
  picture: Blob,
  language: string,
  signal: AbortSignal,
  progress: (share: number) => void = () => {},
): Promise<KeptText | null> {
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
  const png = await encodePng(lifted.ground)
  signal.throwIfAborted()
  return {
    ground: new Blob([png as Uint8Array<ArrayBuffer>], { type: 'image/png' }),
    texts: lifted.texts,
    width: rgba.width,
  }
}
