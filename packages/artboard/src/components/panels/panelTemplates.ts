// SPDX-License-Identifier: Apache-2.0
// Which templates the editor's Templates panel offers (docs/spec/editors.md, Templates).
import type { DocKind, TemplateMeta } from '../../types'
import { docKindFor } from '../../utils/pages'

/**
 * Slides offers presentations; Website & App websites and app screens; Video only the
 * video categories; Design the rest (docs/spec/video.md, 1).
 */
export function panelTemplates<T extends Pick<TemplateMeta, 'category'>>(
  all: T[],
  kind: DocKind,
): T[] {
  const web = (k: DocKind) => k === 'site' || k === 'app'
  return all.filter((meta) => {
    const of = docKindFor(meta.category)
    return web(kind) ? web(of) : of === kind
  })
}

/** the page sizes among the templates ("1920×1080"), most common first */
export function templateSizes(list: TemplateMeta[]): { size: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const meta of list) {
    const size = sizeOf(meta)
    counts.set(size, (counts.get(size) ?? 0) + 1)
  }
  return [...counts].map(([size, count]) => ({ size, count })).sort((a, b) => b.count - a.count)
}

export const sizeOf = (meta: { width: number; height: number }): string =>
  `${meta.width}×${meta.height}`
