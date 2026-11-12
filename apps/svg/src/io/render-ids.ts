// SPDX-License-Identifier: Apache-2.0
import type { Project, SceneNode } from '../model/types'

/**
 * Ids the canvas renders, scoped to one editor instance. The shell keeps hidden
 * tabs mounted on one page, so two SVG tabs (often of the same file) would
 * otherwise share `id`s and resolve each other's `url(#…)` paints, clips and
 * `<use>` references. Every id and local reference in the rendered markup gets
 * the tab's prefix; saved and exported files never see it.
 */
export interface RenderIdScope {
  readonly prefix: string
  /** The project as the canvas renders it; node ids (`data-node-id`) are unchanged. */
  project(project: Project): Project
}

const ID_ATTRIBUTE = /(\sid\s*=\s*["'])/g
const URL_REFERENCE = /url\(\s*(["']|&quot;|&apos;)?#/g
const HREF_REFERENCE = /(\s(?:xlink:)?href\s*=\s*["'])#/g

/** Markup with every `id`, `url(#…)` and `href="#…"` given the prefix. */
export function scopeMarkupIds(markup: string, prefix: string): string {
  return markup
    .replace(ID_ATTRIBUTE, (_match, head: string) => `${head}${prefix}`)
    .replace(URL_REFERENCE, (_match, quote: string | undefined) => `url(${quote ?? ''}#${prefix}`)
    .replace(HREF_REFERENCE, (_match, head: string) => `${head}#${prefix}`)
}

function scopeAttribute(name: string, value: string, prefix: string): string {
  if (name === 'id') return `${prefix}${value}`
  if ((name === 'href' || name === 'xlink:href') && value.startsWith('#'))
    return `#${prefix}${value.slice(1)}`
  return value.replace(
    URL_REFERENCE,
    (_match, quote: string | undefined) => `url(${quote ?? ''}#${prefix}`,
  )
}

function scopeNode(node: SceneNode, prefix: string): SceneNode {
  const attrs =
    node.attrs &&
    Object.fromEntries(
      Object.entries(node.attrs).map(([name, value]) => [
        name,
        scopeAttribute(name, value, prefix),
      ]),
    )
  const scoped = attrs ? { ...node, attrs } : node
  return scoped.type === 'foreign'
    ? { ...scoped, markup: scopeMarkupIds(scoped.markup, prefix) }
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
      scoped = scopeNode(node, prefix)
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
