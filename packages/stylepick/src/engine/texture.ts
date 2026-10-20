// SPDX-License-Identifier: Apache-2.0
/** One texture element per page from the texture item (docs/spec/stylepick.md 5.8.7). */
import type { ArtboardDocument, CanvasElement, Page } from '@gladoffice/artboard/model'
import { textureTile } from '../items/texture'
import type { WriteCtx } from './text'

/** FNV-1a of a string: the texture's seed from its option id. */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return h >>> 0
}

/**
 * Removes the page's top-level textures and inserts the style's one above the leading grounds,
 * with a fixed id; a page whose texture the user set is left as it is, and masters get none.
 */
export function writeTexture(
  page: Page,
  doc: ArtboardDocument,
  ctx: WriteCtx,
  master = false,
): void {
  if (master) return
  const textures = page.elements.filter((el) => el.deco === 'texture')
  if (textures.some((el) => el.custom?.length)) return
  page.elements = page.elements.filter((el) => el.deco !== 'texture')
  const values = ctx.style.values.texture
  const tile = textureTile(values, ctx.roles[values.role], fnv1a(ctx.style.items.texture))
  if (!tile) return
  let at = 0
  while (page.elements[at]?.deco === 'ground') at++
  const texture = {
    id: `${page.id}-texture`,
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
  page.elements.splice(at, 0, texture)
}
