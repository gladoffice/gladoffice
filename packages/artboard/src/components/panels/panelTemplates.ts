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

/**
 * Design's "All" view: the categories in turn, in `order` (then any other, as first met),
 * each giving its next template in the list's own (ranked) order (docs/spec/editors/design.md,
 * Templates panel).
 */
export function interleaveCategories<T extends Pick<TemplateMeta, 'category'>>(
  list: T[],
  order: string[],
): T[] {
  const groups = new Map<string, T[]>(order.map((category) => [category, []]))
  for (const meta of list) {
    const group = groups.get(meta.category)
    if (group) group.push(meta)
    else groups.set(meta.category, [meta])
  }
  const queues = [...groups.values()]
  const out: T[] = []
  for (let round = 0; out.length < list.length; round++)
    for (const queue of queues) if (round < queue.length) out.push(queue[round])
  return out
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
