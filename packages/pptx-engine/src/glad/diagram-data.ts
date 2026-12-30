// SPDX-License-Identifier: Apache-2.0
// A SmartArt's own parts, for an editor that lays the node tree out itself (docs/spec/smartart.md).
import type { ParseContext } from '../parse'

/** the data part (diagrams/dataN.xml), the layout's uniqueId, last segment (`default`,
 * `process1`…), and the data part's pictures (rel id → package path) */
interface DiagramData {
  xml: string
  layoutId?: string
  media?: Record<string, string>
}

declare module '../types' {
  interface PassthroughElement {
    diagramData?: DiagramData
  }
}

/** `ids`: the frame's dgm:relIds */
export function diagramData(
  ids: Record<string, unknown> | undefined,
  ctx: ParseContext,
): DiagramData | undefined {
  const [dm, lo] = [String(ids?.['@_r:dm']), String(ids?.['@_r:lo'])]
  const xml = ctx.diagramDatas?.get(dm)
  if (!xml) return undefined
  const layoutId = /\buniqueId="([^"]+)"/
    .exec(ctx.diagramLayouts?.get(lo) ?? '')?.[1]
    ?.split('/')
    .pop()
  const media = ctx.diagramDataMediaRels?.get(dm)
  return {
    xml,
    ...(layoutId ? { layoutId } : {}),
    ...(media?.size ? { media: Object.fromEntries(media) } : {}),
  }
}
