// SPDX-License-Identifier: Apache-2.0
// New links (docs/spec/shell.md, New links): `#/new/<type>` names a kind of new document.
import { FEATURE_3D, FEATURE_SVG, FEATURE_VIDEO } from '@gladoffice/platform/features'
import { editors, homeCategories, readHashRoute, viewerKinds, type ViewerKind } from './file-kind'
import type { Framework } from '@gladoffice/platform/github-place'
import { libraryAddress, projectIn, type OverlayLibrary } from './libraries'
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
  /**
   * an old library link (`#/new/image?library`, `#/new/svg?assets`, `#/new/audio?sounds`):
   * that library's address instead (docs/spec/libraries.md, 1)
   */
  library?: OverlayLibrary
  /** a website with articles, published as this project (`#/new/site?project=astro`; site-content.md, 1) */
  project?: Framework
}

/** the old library new-links' parameter on each card (docs/spec/libraries.md, 1) */
const OLD_LIBRARY_LINKS: Partial<Record<CategoryId, [string, OverlayLibrary]>> = {
  image: ['library', 'pictures'],
  svg: ['assets', 'svg-assets'],
  audio: ['sounds', 'sounds'],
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
  if (target.category === 'web') return { target: { ...target, ...projectIn(params) } }
  const old = OLD_LIBRARY_LINKS[target.category]
  if (old && params.has(old[0])) return { target: { ...target, library: old[1] } }
  return { target }
}

/**
 * The library address an old library new-link (a raw hash) is rewritten to, or undefined
 * for any other address (docs/spec/libraries.md, 1).
 */
export function libraryLinkAddress(hash: string, withSvg = FEATURE_SVG): string | undefined {
  const library = newRoute(readHashRoute(hash), FEATURE_3D, withSvg)?.target?.library
  return library && libraryAddress({ library })
}

/** A music library piece's address: a copy of it in a new music tab (shell.md, New links). */
export function musicPieceRoute(id: string): string {
  return `#/new/music?${new URLSearchParams({ piece: id })}`
}
