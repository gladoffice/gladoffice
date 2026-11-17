// SPDX-License-Identifier: Apache-2.0
// New links (docs/spec/shell.md, New links): `#/new/<type>` names a kind of new document.
import { FEATURE_3D, FEATURE_SVG, FEATURE_VIDEO } from '@gladoffice/platform/features'
import { editors, homeCategories, viewerKinds, type ViewerKind } from './file-kind'
import { homeCardRegistry, type FeatureSwitch, type NewFormat } from './shell-registry'

/**
 * a Home card id, which names the new document `Home`'s New button makes, or a viewer,
 * whose link asks for a file of its formats (docs/spec/viewers.md, The viewer frame)
 */
type CategoryId = (typeof homeCategories)[number]['id'] | ViewerKind

export type { NewFormat }

export interface NewTarget {
  category: CategoryId
  format?: NewFormat
  /** a music library piece to open a copy of (`#/new/music?piece=<id>`) */
  piece?: string
  /** the 3D editor's sample scene list (`#/new/3d?scenes`; scene3d.md, New from template) */
  scenes?: true
  /** the SVG assets dialog over Home (`#/new/svg?assets`; svg-editor.md, SVG assets) */
  assets?: true
  /** a new Image tab on the image library (`#/new/image?library`; image-editor.md, Image library) */
  library?: true
  /** a new Audio tab with its Sound effects list open (`#/new/audio?sounds`; audio.md, Sound effects) */
  sounds?: true
}

// each Home card's types and each viewer's (shell-registry.ts, `newTypes`)
const table: [CategoryId, readonly (readonly [string, NewFormat?])[]][] = [
  ...homeCardRegistry.map(({ id, newTypes }): [CategoryId, typeof newTypes] => [
    id as CategoryId,
    newTypes,
  ]),
  ...viewerKinds.map((kind): [CategoryId, [string][]] => [
    kind,
    editors[kind].newTypes!.map((name): [string] => [name]),
  ]),
]
/** the switch that hides each card's types (architecture.md, Feature switches) */
const switches = new Map<CategoryId, FeatureSwitch>(
  homeCardRegistry.flatMap((card) =>
    'feature' in card ? [[card.id as CategoryId, card.feature] as const] : [],
  ),
)
const aliases = new Map<string, NewTarget>(
  table.flatMap(([category, names]) =>
    names.map(([name, format]) => [name, { category, ...(format ? { format } : {}) }] as const),
  ),
)

/** A Home card's new link (`#/new/<type>`), which its card is a link to: its first type. */
export function newCardRoute(category: CategoryId): string {
  return `#/new/${table.find(([id]) => id === category)![1][0]![0]}`
}

/**
 * What a hash route (`readHashRoute`) asks of the new-link feature: `undefined` for a route
 * that is not a new link, `{}` for `new` or a type nobody knows (Home), else the target.
 */
export function newRoute(
  route: string,
  with3d = FEATURE_3D,
  withSvg = FEATURE_SVG,
  withVideo = FEATURE_VIDEO,
): { target?: NewTarget } | undefined {
  const match = /^new(?:\/(.*))?$/i.exec(route)
  if (!match) return undefined
  // only `<type>`, a slash and a query may follow `new/`
  const parts = /^([^/?]*)\/?(?:\?(.*))?$/.exec(match[1] ?? '')
  const type = parts?.[1]
  const target = type === undefined ? undefined : aliases.get(type.toLowerCase())
  // a part whose switch is off has unknown types (architecture.md, Feature switches)
  const feature = target && switches.get(target.category)
  if (!target || (feature && !{ '3d': with3d, svg: withSvg, video: withVideo }[feature])) return {}
  const params = new URLSearchParams(parts?.[2] ?? '')
  const piece = target.category === 'music' && params.get('piece')
  if (piece) return { target: { ...target, piece } }
  if (target.category === 'scene3d' && params.has('scenes'))
    return { target: { ...target, scenes: true } }
  if (target.category === 'svg' && params.has('assets'))
    return { target: { ...target, assets: true } }
  if (target.category === 'image' && params.has('library'))
    return { target: { ...target, library: true } }
  if (target.category === 'audio' && params.has('sounds'))
    return { target: { ...target, sounds: true } }
  return { target }
}

/** The SVG assets dialog's address (Home's SVG Vector card count; svg-editor.md, SVG assets) */
export const SVG_ASSETS_ROUTE = '#/new/svg?assets'

/** The image library's address (Home's Image card count; image-editor.md, Image library) */
export const IMAGE_LIBRARY_ROUTE = '#/new/image?library'

/** The Audio editor's sound effects list's address (Home's Audio card count; audio.md, Sound effects) */
export const SOUND_EFFECTS_ROUTE = '#/new/audio?sounds'

/** A music library piece's address: a copy of it in a new music tab (shell.md, New links). */
export function musicPieceRoute(id: string): string {
  return `#/new/music?${new URLSearchParams({ piece: id })}`
}
