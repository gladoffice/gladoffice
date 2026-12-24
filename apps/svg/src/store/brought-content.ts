// SPDX-License-Identifier: Apache-2.0
// Layers that enter a drawing from another one, pasted or as an asset, with what they need of it
// (docs/spec/svg-editor.md, Standard commands): the kept definitions their attributes and markup
// name by id, and the namespaces of other programs' attributes.
import { idsIn, renameMarkupIds, renameNodeIds } from '../io/render-ids'
import { keptDefinitions } from '../io/svg-preserve'
import type { PreservedSvg, Project, SceneNode } from '../model/types'
import type { ClipboardSnapshot, SnapshotSource } from './editor.svelte'

const XMLNS = 'xmlns:'
type Nodes = ClipboardSnapshot['nodes']

const markupIds = (markup: string) => idsIn((rename) => renameMarkupIds(markup, rename))

const nodeIds = (nodes: Nodes | SceneNode[]) =>
  idsIn((rename) => {
    for (const node of Object.values(nodes)) renameNodeIds(node, rename)
  })

/** What the nodes need of the drawing they are taken from. */
export function sourceOf(project: Project, nodes: SceneNode[]): SnapshotSource {
  return {
    defs: usedDefinitions(project, nodes),
    namespaces: declared(project.preserved?.rootAttributes),
  }
}

/** The namespace URI of each prefix the attributes declare. */
const declared = (attributes: Record<string, string> = {}): Record<string, string> =>
  Object.fromEntries(
    Object.entries(attributes)
      .filter(([name]) => name.startsWith(XMLNS))
      .map(([name, uri]) => [name.slice(XMLNS.length), uri]),
  )

/** The kept definitions of `project` that the nodes use, and those that these use. */
function usedDefinitions(project: Project, nodes: SceneNode[]): string[] {
  const definitions = keptDefinitions(project.preserved?.defs ?? '').map((markup) => ({
    markup,
    ...markupIds(markup),
  }))
  if (definitions.length === 0) return []
  const holder = new Map(definitions.flatMap((d) => Array.from(d.own, (id) => [id, d] as const)))
  const used = new Set<(typeof definitions)[number]>()
  const named = nodeIds(nodes).used
  // a definition found adds the ids it names to the set being walked
  for (const id of named) {
    const definition = holder.get(id)
    if (!definition || used.has(definition)) continue
    used.add(definition)
    for (const next of definition.used) named.add(next)
  }
  return definitions.filter((definition) => used.has(definition)).map(({ markup }) => markup)
}

/**
 * The snapshot's nodes as `project` takes them, and its kept parts with what they bring; nodes
 * without a source are the drawing's own.
 */
export function adopt(
  project: Project,
  { nodes, source }: ClipboardSnapshot,
): { nodes: Nodes; preserved?: PreservedSvg } {
  if (!source) return { nodes }
  const kept = project.preserved ?? { rootAttributes: {}, head: [], defs: '' }
  const renamed = withDefinitions(project, kept.defs, nodes, source.defs)
  const named = withNamespaces(kept.rootAttributes, renamed.nodes, source.namespaces)
  const defs = kept.defs + renamed.added.join('')
  const { rootAttributes } = named
  return {
    nodes: named.nodes,
    ...(defs !== kept.defs || rootAttributes !== kept.rootAttributes
      ? { preserved: { ...kept, defs, rootAttributes } }
      : {}),
  }
}

/**
 * The definitions to add: none the drawing has already, and under new names, in the nodes too,
 * when it uses one of theirs for something else.
 */
function withDefinitions(
  project: Project,
  kept: string,
  nodes: Nodes,
  defs: string[],
): { nodes: Nodes; added: string[] } {
  if (defs.length === 0) return { nodes, added: [] }
  const here = new Set(keptDefinitions(kept))
  const taken = new Set([...markupIds(kept).own, ...nodeIds(project.nodes).own])
  const own = markupIds(defs.join('')).own
  for (let copy = 1; ; copy += 1) {
    // `_`: Chromium reads a hyphen in `begin="id.end"` as a minus sign
    const rename = (id: string) => (copy > 1 && own.has(id) ? `${id}_${copy}` : id)
    const added = defs
      .map((definition) => renameMarkupIds(definition, rename))
      .filter((definition) => !here.has(definition))
    if (added.some((definition) => [...markupIds(definition).own].some((id) => taken.has(id))))
      continue
    return {
      nodes: Object.fromEntries(
        Object.entries(nodes).map(([id, node]) => [id, renameNodeIds(node, rename)]),
      ),
      added,
    }
  }
}

/**
 * Every prefix the nodes use declared, or the saved file is not XML: on the root, or on the
 * layer where the root's prefix means another namespace. An attribute whose namespace is not
 * known goes.
 */
function withNamespaces(
  rootAttributes: Record<string, string>,
  nodes: Nodes,
  source: Record<string, string>,
): { nodes: Nodes; rootAttributes: Record<string, string> } {
  const own = Object.values(nodes).map((node) => declared(node.attrs))
  const known: Record<string, string> = Object.assign({}, ...own, source)
  const root = { ...rootAttributes }
  let grew = false
  /** whether the root declares the prefix as this namespace, now or already */
  const onRoot = (prefix: string, uri: string) => {
    if (root[XMLNS + prefix] === undefined) {
      root[XMLNS + prefix] = uri
      grew = true
    }
    return root[XMLNS + prefix] === uri
  }
  const next = Object.fromEntries(
    Object.entries(nodes).map(([id, node]) => {
      const markup = `${node.preservedChildren ?? ''}${node.type === 'foreign' ? node.markup : ''}`
      for (const [prefix, uri] of Object.entries(known))
        if (markup.includes(`${prefix}:`) && !markup.includes(`${XMLNS}${prefix}=`))
          onRoot(prefix, uri)
      if (!Object.keys(node.attrs ?? {}).some((name) => name.includes(':'))) return [id, node]
      const attrs = { ...node.attrs }
      for (const name of Object.keys(attrs)) {
        const prefix = name.slice(0, Math.max(0, name.indexOf(':')))
        if (!prefix || prefix === 'xml' || prefix === 'xmlns' || attrs[XMLNS + prefix]) continue
        const uri = known[prefix]
        if (uri === undefined) delete attrs[name]
        else if (!onRoot(prefix, uri)) attrs[XMLNS + prefix] = uri
      }
      return [id, { ...node, attrs }]
    }),
  )
  return { nodes: next, rootAttributes: grew ? root : rootAttributes }
}
