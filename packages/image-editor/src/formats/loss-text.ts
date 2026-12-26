// SPDX-License-Identifier: Apache-2.0
// What an opened file loses on a save, in words (docs/spec/image-editor.md, What a file holds
// beside the picture). Loaded, with the late strings, only for such a file.
import { lateTexts } from '../late/strings.svelte'
import type { ToolContext } from '../tools/context'
import type { Loss, LossKey } from './losses'

/** which adjustment layers were saved or restored as pixels */
export async function flattenedText(
  names: readonly string[],
  lang: string,
  key: 'restoredFlat' | 'savedAdjustments',
): Promise<string> {
  const list = new Intl.ListFormat(lang, { type: 'conjunction' }).format(names)
  return (await lateTexts(lang))(key).replace('{layers}', () => list)
}

/** the notice as a Photoshop text is drawn again without its own settings (Tools › Text stays editable) */
export async function tellTextLoss(ctx: ToolContext): Promise<void> {
  const [t, { default: Notice }] = await Promise.all([
    lateTexts(ctx.lang ?? 'en'),
    import('./Notice.svelte'),
  ])
  ctx.dialog(Notice, { message: t('lossTextSettings') })
}

/** `undrawn`: what a PSD keeps though no picture shows it; `asks`: the first Save asks where to save (not in a linked tab) */
export async function lossText(
  loses: readonly Loss[],
  undrawn: readonly Loss[],
  lang: string,
  asks: boolean,
): Promise<string> {
  const t = await lateTexts(lang)
  const named = (list: readonly Loss[]) =>
    new Intl.ListFormat(lang, { type: 'conjunction' }).format(
      list.map((loss) => t(`loss${loss[0]!.toUpperCase()}${loss.slice(1)}` as LossKey)),
    )
  const items = loses.filter((loss) => loss !== 'colors' && loss !== 'hdr')
  return [
    ...(undrawn.length ? [t('lossUndrawn').replace('{items}', () => named(undrawn))] : []),
    ...(undrawn.includes('artboards') ? [t('lossArtboardsMoved')] : []),
    ...(undrawn.includes('guides') ? [t('lossGuidesMoved')] : []),
    ...(items.length ? [t('lossNotKept').replace('{items}', () => named(items))] : []),
    ...(items.length && asks ? [t('lossAsks')] : []),
    ...(loses.includes('hdr') ? [t('lossHdr')] : []),
    ...(loses.includes('colors') ? [t('lossColors')] : []),
  ].join(' ')
}
