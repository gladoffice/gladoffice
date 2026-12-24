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

/** a start tag; quoted values may hold a `>` */
const TAG = /<[a-z](?:[^<>"']|"[^"]*"|'[^']*')*>/gi
const ATTRIBUTE = /(\s([\w:.-]+)\s*=\s*)("[^"]*"|'[^']*')/g
const STYLE_TEXT = /(<(?:[\w-]+:)?style\b[^>]*>)([^<]*)/gi
/** `url(#id)`; the quotes may be written as entities, and a quoted id may hold spaces */
const URL_REFERENCE = /(url\(\s*("|'|&quot;|&apos;|&#3[49];)?#)([^)]*?)(?=\2\s*\))/gi
/** `id.end`, `id.click`… in a SMIL `begin` or `end` list, not the `0.5s` of a time */
const SMIL_EVENT = /(^|;)(\s*)([^\s;.()]+)(?=\.[a-z])/gi

/** What an id becomes; `own` where an element has it, not where one is named by it. */
type Rename = (id: string, own: boolean) => string

/** The `url(#…)` of a paint, a style or a stylesheet renamed. */
export const renameCssIds = (css: string, rename: Rename): string =>
  css.replace(
    URL_REFERENCE,
    (_match, head: string, _quote, id: string) => `${head}${rename(id, false)}`,
  )

/**
 * The ids in one attribute renamed. This is the only place that knows where SVG names an id:
 * whoever asks what some content refers to goes through it (`idsIn`).
 */
export function renameAttributeIds(name: string, value: string, rename: Rename): string {
  if (name === 'id') return rename(value, true)
  if (name === 'href' || name.endsWith(':href'))
    return value.startsWith('#') ? `#${rename(value.slice(1), false)}` : value
  if (name === 'begin' || name === 'end')
    return value.replace(
      SMIL_EVENT,
      (_match, before: string, space: string, id: string) =>
        `${before}${space}${rename(id, false)}`,
    )
  if (name === 'aria-labelledby' || name === 'aria-describedby')
    return value.replace(/\S+/g, (id) => rename(id, false))
  // another program's list of its own definitions (inkscape:path-effect)
  if (name.includes(':') && /^#[^#;]+(;#[^#;]+)*$/.test(value))
    return value.replace(/[^#;]+/g, (id) => rename(id, false))
  return renameCssIds(value, rename)
}

/** Markup with every id it has or names renamed. */
export function renameMarkupIds(markup: string, rename: Rename): string {
  // ids are the same with an `&` written as an entity here and as itself in a node's attributes
  const inMarkup: Rename = (id, own) =>
    id.includes('&')
      ? rename(id.replaceAll('&amp;', '&'), own).replaceAll('&', '&amp;')
      : rename(id, own)
  return markup
    .replace(TAG, (tag) =>
      tag.replace(
        ATTRIBUTE,
        (_match, head: string, name: string, quoted: string) =>
          `${head}${quoted[0]}${renameAttributeIds(name, quoted.slice(1, -1), inMarkup)}${quoted[0]}`,
      ),
    )
    .replace(
      STYLE_TEXT,
      (_match, tag: string, css: string) => `${tag}${renameCssIds(css, inMarkup)}`,
    )
}

export const scopeMarkupIds = (markup: string, prefix: string): string =>
  renameMarkupIds(markup, (id) => `${prefix}${id}`)

/** A node with every id in its attributes, kept children and kept markup renamed. */
export function renameNodeIds(node: SceneNode, rename: Rename): SceneNode {
  const next = { ...node }
  if (node.attrs)
    next.attrs = Object.fromEntries(
      Object.entries(node.attrs).map(([name, value]) => [
        name,
        renameAttributeIds(name, value, rename),
      ]),
    )
  if (node.preservedChildren)
    next.preservedChildren = renameMarkupIds(node.preservedChildren, rename)
  if (next.type === 'foreign') next.markup = renameMarkupIds(next.markup, rename)
  return next
}

/** The ids that content has (`own`) and names (`used`): `read` renames it, to no effect. */
export function idsIn(read: (rename: Rename) => void): { own: Set<string>; used: Set<string> } {
  const ids = { own: new Set<string>(), used: new Set<string>() }
  read((id, own) => {
    ids[own ? 'own' : 'used'].add(id)
    return id
  })
  return ids
}

/** `idsIn` of one element's attributes. */
export const elementIds = (element: Element) =>
  idsIn((rename) => {
    for (const { name, value } of Array.from(element.attributes))
      renameAttributeIds(name, value, rename)
  })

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
