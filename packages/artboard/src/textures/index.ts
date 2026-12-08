// SPDX-License-Identifier: Apache-2.0
/**
 * Procedural textures for the editor (docs/spec/editors.md, Shades and procedural
 * textures): the settings a new texture starts from, and the generator as its own chunk.
 */
import { TEXTURE_KINDS, type Fill, type TextureKind, type TextureSpec } from '../types'
import { isGradient } from '../utils/fills'

export { TEXTURE_KINDS, type TextureKind }

/** each kind's name (English source of its i18n key) */
export const TEXTURE_NAMES: Record<TextureKind, string> = {
  paper: 'Paper grain',
  fibre: 'Fibrous paper',
  concrete: 'Concrete',
  linen: 'Linen',
  wood: 'Wood grain',
  metal: 'Brushed metal',
  noise: 'Film grain',
  terrazzo: 'Terrazzo',
  halftone: 'Halftone',
  riso: 'Riso grain',
}

/** the colour a texture is made over: a solid fill, white for a gradient */
export const textureBase = (fill: Fill | undefined): string =>
  fill === undefined || isGradient(fill) ? '#ffffff' : /^none$/i.test(fill) ? 'transparent' : fill

/** a texture of `kind` over `base`, keeping the other settings of `from` */
export function textureSpec(
  kind: TextureKind,
  base: string,
  from?: Partial<TextureSpec>,
): TextureSpec {
  return {
    seed: 1,
    scale: 1,
    contrast: 0.5,
    blend: 'multiply',
    opacity: 0.6,
    ...from,
    kind,
    base,
  }
}

/** the generator, loaded on first use (its own chunk) */
export const loadTextures = () => import('./procedural')
