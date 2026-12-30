// SPDX-License-Identifier: Apache-2.0
// Rasterizing a shape or text layer (docs/spec/image-editor.md, Layer model › Shape layers;
// Tools › Text stays editable): Layer › Rasterize layer, and the question a pixel tool's press
// on a shape or text layer asks first (the model side is ./drop-source.ts). Loaded on use.
import '../late/words'
import type { PictureDoc } from '../doc'
import type { ToolContext } from '../tools/context'
import { lateText } from '../late/strings.svelte'
import Question from '../Question.svelte'
import { rasterizeLayer } from './drop-source'

export { rasterizeLayer } from './drop-source'

/** "This shape (or text) layer must be rasterized before proceeding…" with Cancel and Rasterize, centred */
export function askRasterize(
  ctx: ToolContext,
  target: ReturnType<PictureDoc['captureTarget']>,
): void {
  const layer = target()
  if (!(layer?.text || layer?.shape)) return
  const lang = ctx.lang ?? 'en'
  ctx.dialog(
    Question,
    {
      kind: 'rasterize',
      title: ctx.t('rasterizeLayer'),
      message: lateText(lang, layer.text ? 'rasterizeTextQuestion' : 'rasterizeQuestion'),
      yes: lateText(lang, 'rasterize'),
      no: ctx.t('cancel'),
      primary: 'yes',
      done: (yes: boolean) => {
        if (yes) void ctx.enqueue(() => rasterizeLayer(ctx.doc, target))
      },
    },
    { centred: true },
  )
}
