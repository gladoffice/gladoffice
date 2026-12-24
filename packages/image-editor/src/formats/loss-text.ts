// SPDX-License-Identifier: Apache-2.0
// What an opened file loses on a save, in words (docs/spec/image-editor.md, What a file holds
// beside the picture). Loaded, with the late strings, only for such a file.
import { lateTexts, type LateKey } from '../late/strings.svelte'
import type { Loss } from './losses'

const WORDS: Record<Exclude<Loss, 'colors' | 'hdr'>, LateKey> = {
  pages: 'lossPages',
  frames: 'lossFrames',
  layers: 'lossLayers',
  bits: 'lossBits',
  cmyk: 'lossCmyk',
  metadata: 'lossMetadata',
  smartObjects: 'lossSmartObjects',
  effects: 'lossEffects',
  blends: 'lossBlends',
  masks: 'lossMasks',
  fill: 'lossFill',
  blendIf: 'lossBlendIf',
  maskEdges: 'lossMaskEdges',
  outside: 'lossOutside',
  adjustments: 'lossAdjustments',
  guides: 'lossGuides',
  channels: 'lossChannels',
  paths: 'lossPaths',
  comps: 'lossComps',
  motion: 'lossMotion',
}

/** which adjustment layers a recovery copy brought back as pixels (Recovery copies) */
export async function flattenedText(names: readonly string[], lang: string): Promise<string> {
  const list = new Intl.ListFormat(lang, { type: 'conjunction' }).format(names)
  return (await lateTexts(lang))('restoredFlat').replace('{layers}', () => list)
}

/** `asks`: the first Save asks where to save (not in a linked tab) */
export async function lossText(
  loses: readonly Loss[],
  lang: string,
  asks: boolean,
): Promise<string> {
  const t = await lateTexts(lang)
  const items = loses.flatMap((loss) =>
    loss === 'colors' || loss === 'hdr' ? [] : [t(WORDS[loss])],
  )
  const list = new Intl.ListFormat(lang, { type: 'conjunction' }).format(items)
  return [
    ...(items.length ? [t('lossNotKept').replace('{items}', () => list)] : []),
    ...(items.length && asks ? [t('lossAsks')] : []),
    ...(loses.includes('hdr') ? [t('lossHdr')] : []),
    ...(loses.includes('colors') ? [t('lossColors')] : []),
  ].join(' ')
}
