// SPDX-License-Identifier: Apache-2.0
// The kept `<defs>` that layers bring into another drawing (docs/spec/svg-editor.md, Standard
// commands): a pattern, a symbol, a clip path… their attributes and markup name by id.
import { markupIds, renameMarkupIds, renameNodeIds } from '../io/render-ids'
import { keptDefinitions } from '../io/svg-preserve'
import type { PreservedSvg, Project, SceneNode } from '../model/types'
import type { ClipboardSnapshot } from './editor.svelte'

/** The kept definitions of `project` that the nodes use, and those that these use. */
export function usedDefinitions(project: Project, nodes: SceneNode[]): string[] {
  const definitions = keptDefinitions(project.preserved?.defs ?? '')
  if (definitions.length === 0) return []
  const named = new Set<string>()
  const note = (id: string) => {
    named.add(id)
    return id
  }
  for (const node of nodes) renameNodeIds(node, note)
  const holder = new Map(definitions.flatMap((d) => markupIds(d).map((id) => [id, d] as const)))
  const used = new Set<string>()
  // a definition found adds the ids it names to the set being walked
  for (const id of named) {
    const definition = holder.get(id)
    if (!definition || used.has(definition)) continue
    used.add(definition)
    renameMarkupIds(definition, note)
  }
  return definitions.filter((definition) => used.has(definition))
}

/**
 * The snapshot's nodes and the drawing's kept parts with its definitions added: none the drawing
 * has already, and under new names when it uses one of theirs for something else.
 */
export function withDefinitions(
  project: Project,
  snapshot: ClipboardSnapshot,
): { nodes: ClipboardSnapshot['nodes']; preserved?: PreservedSvg } {
  if (!snapshot.defs?.length) return { nodes: snapshot.nodes }
  const kept = project.preserved ?? { rootAttributes: {}, head: [], defs: '' }
  const here = new Set(keptDefinitions(kept.defs))
  const taken = new Set([
    ...markupIds(kept.defs),
    ...Object.values(project.nodes).flatMap((node) => [
      ...(node.attrs?.id ? [node.attrs.id] : []),
      ...(node.type === 'foreign' ? markupIds(node.markup) : []),
    ]),
  ])
  const own = new Set(snapshot.defs.flatMap(markupIds))
  for (let copy = 1; ; copy += 1) {
    const rename = (id: string) => (copy > 1 && own.has(id) ? `${id}-${copy}` : id)
    const added = snapshot.defs
      .map((definition) => renameMarkupIds(definition, rename))
      .filter((definition) => !here.has(definition))
    if (added.some((definition) => markupIds(definition).some((id) => taken.has(id)))) continue
    return {
      nodes: Object.fromEntries(
        Object.entries(snapshot.nodes).map(([id, node]) => [id, renameNodeIds(node, rename)]),
      ),
      ...(added.length > 0 ? { preserved: { ...kept, defs: kept.defs + added.join('') } } : {}),
    }
  }
}
