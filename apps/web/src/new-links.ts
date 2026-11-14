// SPDX-License-Identifier: Apache-2.0
// New links (docs/spec/shell.md, New links): `#/new/<type>` names a kind of new document.
import { FEATURE_3D, FEATURE_SVG, FEATURE_VIDEO } from '@gladoffice/platform/features'
import { homeCategories, viewerKinds, type ViewerKind } from './file-kind'

/**
 * a Home card id, which names the new document `Home`'s New button makes, or a viewer,
 * whose link asks for a file of its formats (docs/spec/viewers.md, The viewer frame)
 */
type CategoryId = (typeof homeCategories)[number]['id'] | ViewerKind

/**
 * The format a link starts a document in. `xlsx` and `docx` are Sheets' and Docs' own
 * defaults, so they need nothing more; `pptx` and `md` start Slides and Code & Text on a
 * file in that format. `csv` is `xlsx`: Sheets keeps a workbook and has no CSV start.
 */
export type NewFormat = 'pptx' | 'xlsx' | 'docx' | 'md'

export interface NewTarget {
  category: CategoryId
  format?: NewFormat
  /** a music library piece to open a copy of (`#/new/music?piece=<id>`) */
  piece?: string
  /** the 3D editor's sample scene list (`#/new/3d?scenes`; scene3d.md, New from template) */
  scenes?: true
  /** the SVG assets dialog over Home (`#/new/svg?assets`; svg-editor.md, SVG assets) */
  assets?: true
}

const table: [CategoryId, [string, NewFormat?][]][] = [
  ['docs', [['doc'], ['docs'], ['docx', 'docx'], ['word', 'docx'], ['document']]],
  [
    'sheets',
    [
      ['sheet'],
      ['sheets'],
      ['xlsx', 'xlsx'],
      ['csv', 'xlsx'],
      ['xls', 'xlsx'],
      ['excel', 'xlsx'],
      ['spreadsheet'],
    ],
  ],
  [
    'slides',
    [
      ['slides'],
      ['slide'],
      ['pptx', 'pptx'],
      ['ppt', 'pptx'],
      ['powerpoint', 'pptx'],
      ['presentation'],
    ],
  ],
  ['pdf', [['pdf']]],
  ['design', [['design']]],
  ['web', [['site'], ['app'], ['website'], ['web'], ['mobile']]],
  // a new video document (video.md, 2); the Video viewer's link is `player`
  ['movie', [['video'], ['movie'], ['clip']]],
  ['code', [['text'], ['txt'], ['md', 'md'], ['markdown', 'md'], ['code']]],
  ['music', [['music'], ['sound'], ['song'], ['score'], ['scores']]],
  ['image', [['image'], ['picture'], ['photo']]],
  ['svg', [['svg'], ['vector'], ['drawing']]],
  ['audio', [['audio'], ['wav'], ['recording']]],
  ['scene3d', [['3d'], ['scene'], ['glb']]],
  ...viewerKinds.map((kind): [CategoryId, [string][]] => [
    kind,
    [[kind === 'video' ? 'player' : kind]],
  ]),
]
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
  if (
    !target ||
    (!with3d && target.category === 'scene3d') ||
    (!withSvg && target.category === 'svg') ||
    (!withVideo && target.category === 'movie')
  )
    return {}
  const params = new URLSearchParams(parts?.[2] ?? '')
  const piece = target.category === 'music' && params.get('piece')
  if (piece) return { target: { ...target, piece } }
  if (target.category === 'scene3d' && params.has('scenes'))
    return { target: { ...target, scenes: true } }
  if (target.category === 'svg' && params.has('assets'))
    return { target: { ...target, assets: true } }
  return { target }
}

/** The SVG assets dialog's address (Home's SVG Vector card count; svg-editor.md, SVG assets) */
export const SVG_ASSETS_ROUTE = '#/new/svg?assets'

/** A music library piece's address: a copy of it in a new music tab (shell.md, New links). */
export function musicPieceRoute(id: string): string {
  return `#/new/music?${new URLSearchParams({ piece: id })}`
}
