// SPDX-License-Identifier: Apache-2.0
// Which templates the editor's Templates panel offers (docs/spec/editors.md, Templates).
import type { TemplateMeta } from '../../types'
import { docKindFor } from '../../utils/pages'

/** Slides offers presentations only; Design offers every template. */
export const panelTemplates = (all: TemplateMeta[], deck: boolean): TemplateMeta[] =>
  deck ? all.filter((meta) => docKindFor(meta.category) === 'deck') : all

/** the page sizes among the templates ("1920×1080"), most common first */
export function templateSizes(list: TemplateMeta[]): { size: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const meta of list) {
    const size = `${meta.width}×${meta.height}`
    counts.set(size, (counts.get(size) ?? 0) + 1)
  }
  return [...counts].map(([size, count]) => ({ size, count })).sort((a, b) => b.count - a.count)
}
