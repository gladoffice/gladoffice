// SPDX-License-Identifier: Apache-2.0
import type { Project, SceneNode } from '../model/types'

/**
 * Ids the canvas renders, scoped to one editor instance. The shell keeps hidden
 * tabs mounted on one page, so two SVG tabs (often of the same file) would
 * otherwise share `id`s and resolve each other's `url(#…)` paints, clips and
 * `<use>` references. Every id and local reference in the rendered markup gets
 * the tab's prefix; saved and exported files never see it.
 */
interface RenderIdScope {
  readonly prefix: string
  /** The project as the canvas renders it; node ids (`data-node-id`) are unchanged. */
  project(project: Project): Project
}

const ID_ATTRIBUTE = /(\sid\s*=\s*["'])([^"']*)/g
const URL_REFERENCE = /(url\(\s*(?:["']|&quot;|&apos;)?#)([^"')&\s]*)/g
const HREF_REFERENCE = /(\s(?:xlink:)?href\s*=\s*["']#)([^"']*)/g

type Rename = (id: string) => string

/** Markup with every id in an `id`, `url(#…)` and `href="#…"` renamed. */
export function renameMarkupIds(markup: string, rename: Rename): string {
  const renamed = (_match: string, head: string, id: string) => `${head}${rename(id)}`
  return markup
    .replace(ID_ATTRIBUTE, renamed)
    .replace(URL_REFERENCE, renamed)
    .replace(HREF_REFERENCE, renamed)
}

/** The ids the markup's elements have. */
export const markupIds = (markup: string): string[] =>
  [...markup.matchAll(ID_ATTRIBUTE)].map((match) => match[2]!)

export const scopeMarkupIds = (markup: string, prefix: string): string =>
  renameMarkupIds(markup, (id) => `${prefix}${id}`)

function renameAttribute(name: string, value: string, rename: Rename): string {
  if (name === 'id') return rename(value)
  if ((name === 'href' || name === 'xlink:href') && value.startsWith('#'))
    return `#${rename(value.slice(1))}`
  return value.replace(URL_REFERENCE, (_match, head: string, id: string) => `${head}${rename(id)}`)
}

/** A node with the ids in its attributes and kept markup renamed. */
export function renameNodeIds(node: SceneNode, rename: Rename): SceneNode {
  const attrs =
    node.attrs &&
    Object.fromEntries(
      Object.entries(node.attrs).map(([name, value]) => [
        name,
        renameAttribute(name, value, rename),
      ]),
    )
  const scoped = attrs ? { ...node, attrs } : node
  return scoped.type === 'foreign'
    ? { ...scoped, markup: renameMarkupIds(scoped.markup, rename) }
    : scoped
}

export function createRenderIdScope(prefix: string): RenderIdScope {
  // Playback rebuilds the project every frame but keeps unchanged nodes, so a
  // node is rewritten once, not per frame.
  const nodes = new WeakMap<SceneNode, SceneNode>()
  let defs: { source: string; scoped: string } | null = null
  const scopedNode = (node: SceneNode) => {
    let scoped = nodes.get(node)
    if (!scoped) {
      scoped = renameNodeIds(node, (id) => `${prefix}${id}`)
      nodes.set(node, scoped)
    }
    return scoped
  }
  const scopedDefs = (source: string) => {
    if (defs?.source !== source) defs = { source, scoped: scopeMarkupIds(source, prefix) }
    return defs.scoped
  }
  return {
    prefix,
    project(project) {
      return {
        ...project,
        nodes: Object.fromEntries(
          Object.entries(project.nodes).map(([id, node]) => [id, scopedNode(node)]),
        ),
        ...(project.preserved
          ? { preserved: { ...project.preserved, defs: scopedDefs(project.preserved.defs) } }
          : {}),
      }
    },
  }
}
