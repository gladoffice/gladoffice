// SPDX-License-Identifier: Apache-2.0
import type { TranslationMessage } from '../i18n'
import type { Project } from './types'

/**
 * The most levels of nesting, the root and the shape counted: the import, the canvas and the
 * exports recurse. Under half of what the weakest browser draws (docs/spec/svg-editor.md, Deep nesting).
 */
export const MAX_LEVELS = 50

export class NestedTooDeepError extends Error {
  constructor() {
    super(
      `Unable to import SVG: its groups are nested more than ${MAX_LEVELS} levels deep. Ungroup some of them in the app it was made in.`,
    )
    this.name = 'NestedTooDeepError'
  }
}

/** NestedTooDeepError's sentence in the editor's language. */
export const TOO_DEEP: TranslationMessage = {
  key: 'io.svg.nestedTooDeep',
  vars: { levels: MAX_LEVELS },
}

function levelsOf(project: Project): number {
  let levels = 1
  for (let ids = project.rootIds; ids.length > 0; levels += 1)
    ids = ids.flatMap((id) => {
      const node = project.nodes[id]
      return node?.type === 'group' ? node.children : []
    })
  return levels
}

/** Whether `after` passes the limit; a drawing already past it may still be edited, not deepened. */
export function nestsTooDeep(after: Project, before?: Project): boolean {
  const levels = levelsOf(after)
  return levels > MAX_LEVELS && (!before || levels > levelsOf(before))
}
