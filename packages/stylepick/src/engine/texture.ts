// SPDX-License-Identifier: Apache-2.0
/** One texture element per page from the texture item (docs/spec/stylepick.md 5.8.7). */
import type { ArtboardDocument, CanvasElement, Page } from '@gladoffice/artboard/model'
import { sampleId } from '@gladoffice/artboard/utils/sample'
import { fnv1a } from '../hash'
import { textureTile } from '../items/texture'
import type { WriteCtx } from './text'

/**
 * Removes the page's top-level textures and inserts the style's one above the leading grounds,
 * with a sample's fixed id; a page whose texture the user set is left as it is, and masters get none.
 * Whether the page now has the style's texture (none included).
 */
export function writeTexture(
  page: Page,
  doc: ArtboardDocument,
  ctx: WriteCtx,
  master = false,
): boolean {
  if (master) return false
  const textures = page.elements.filter((el) => el.deco === 'texture')
  if (textures.some((el) => el.custom?.length)) return false
  page.elements = page.elements.filter((el) => el.deco !== 'texture')
  const values = ctx.style.values.texture
  const tile = textureTile(values, ctx.roles[values.role], fnv1a(ctx.style.items.texture))
  if (!tile) return true
  let at = 0
  while (page.elements[at]?.deco === 'ground') at++
  const texture = {
    id: '',
    type: 'shape',
    deco: 'texture',
    shapeId: 'rect',
    x: 0,
    y: 0,
    width: doc.width,
    height: page.height ?? doc.height,
    rotation: 0,
    opacity: 1,
    locked: true,
    fill: 'transparent',
    strokeWidth: 0,
    fillImage: { src: tile.src, mode: 'tile', tile: tile.tile },
  } as CanvasElement
  texture.id = sampleId(texture, `${page.id}-texture`)
  page.elements.splice(at, 0, texture)
  return true
}
