// SPDX-License-Identifier: MIT
/**
 * Auto-animate for templates (AUTHORING.md, Auto-animate; docs/spec/editors.md,
 * Auto-animate): plans each page with the editor's own choreographer and writes the
 * `animation`, `transition` and `advanceAfter` members into the template's JSON text in
 * its own formatting. Used by tools/auto-animate.mjs and the tests.
 */
import { autoAnimate } from '../../artboard/src/animation/auto.ts'
import { member, parseWithOffsets } from './infer-roles-core.mjs'

/** the choreography each animated category gets */
export const CATEGORY_MODES = {
  presentation: 'presentation',
  video: 'video',
  'mobile-video': 'video',
  'social-story': 'video',
  website: 'web',
  'mobile-app': 'app',
  'social-post': 'intro',
  banner: 'intro',
  invitation: 'intro',
  card: 'intro',
  announcement: 'intro',
  logo: 'logo',
}
/** categories that play: everything else is print-first and gets no motion */
export const modeOf = (category) => CATEGORY_MODES[category] ?? null

/** does any element of the template carry an effect (hand-made animations)? */
export function hasAnimations(t) {
  const walk = (els) =>
    (els ?? []).some(
      (el) => el.animation !== undefined || el.animations !== undefined || walk(el.children),
    )
  return t.pages.some((p) => walk(p.elements))
}

/**
 * What to write for a template: per page, the new effects by element id and the page's new
 * transition and time; `strip` lists pages of a print-first template that lose theirs.
 * `{ skip }` says why a template is left as it is.
 */
export function planTemplate(t) {
  const mode = modeOf(t.category)
  if (!mode) {
    const strip = t.pages.flatMap((p, index) =>
      p.transition !== undefined || p.advanceAfter !== undefined ? [index] : [],
    )
    return strip.length ? { mode: null, pages: [], strip } : { skip: 'print-first' }
  }
  if (hasAnimations(t)) return { skip: 'already animated' }
  const pages = t.pages.map((page, index) => {
    const size = { width: t.width, height: page.height ?? t.height }
    const out = autoAnimate(page, mode, size, index, t.pages[index - 1])
    const elements = new Map()
    const walk = (els) => {
      for (const el of els) {
        if (el.animation) elements.set(el.id, el.animation)
        if (el.type === 'group') walk(el.children)
      }
    }
    walk(out.elements)
    return {
      index,
      elements,
      ...(out.transition && !page.transition ? { transition: out.transition } : {}),
      ...(out.advanceAfter !== undefined && page.advanceAfter === undefined
        ? { advanceAfter: out.advanceAfter }
        : {}),
    }
  })
  return { mode, pages, strip: [] }
}

/** the element objects of a page node, by id (group children included) */
function elementNodes(pageNode) {
  const out = new Map()
  const visit = (list) => {
    for (const node of list?.items ?? []) {
      const id = member(node, 'id')?.value.value
      if (id !== undefined) out.set(id, node)
      visit(member(node, 'children')?.value)
    }
  }
  visit(member(pageNode, 'elements')?.value)
  return out
}

/** how an object's members are laid out: the separator before a member, the colon, the indent */
function layout(text, obj) {
  const n = obj.members.length
  const last = obj.members[n - 1]
  const sep =
    n > 1
      ? text.slice(obj.members[n - 2].value.end, last.keyStart)
      : `,${text.slice(obj.start + 1, last.keyStart)}`
  const colon = text.slice(last.keyEnd, last.valueStart)
  const close = text.slice(last.value.end, obj.end - 1)
  const indent = sep.includes('\n') ? sep.slice(sep.lastIndexOf('\n') + 1) : ''
  const closeIndent = close.includes('\n') ? close.slice(close.lastIndexOf('\n') + 1) : ''
  const unit = indent.length > closeIndent.length ? indent.slice(closeIndent.length) : ''
  return { sep, colon, indent, unit, multiline: sep.includes('\n') }
}

/** a value as the file writes it at a member's indent */
function valueText(value, { indent, unit, multiline }) {
  if (!multiline || typeof value !== 'object' || value === null) return JSON.stringify(value)
  return JSON.stringify(value, null, unit || ' ').replace(/\n/g, `\n${indent}`)
}

/** the edits that set `fields` ([key, value]) on an object: replace a member, else add it last */
function setMembers(text, obj, fields) {
  const edits = []
  const look = layout(text, obj)
  const add = []
  for (const [key, value] of fields) {
    const m = member(obj, key)
    if (m) edits.push({ pos: m.value.start, end: m.value.end, str: valueText(value, look) })
    else add.push(`${look.sep}${JSON.stringify(key)}${look.colon}${valueText(value, look)}`)
  }
  if (add.length) edits.push({ pos: obj.members.at(-1).value.end, str: add.join('') })
  return edits
}

/** the edits that take members away with the spacing before them */
function removeMembers(obj, keys) {
  const edits = []
  obj.members.forEach((m, i) => {
    if (!keys.includes(m.key)) return
    const previous = obj.members[i - 1]
    const next = obj.members[i + 1]
    edits.push(
      previous
        ? { pos: previous.value.end, end: m.value.end, str: '' }
        : { pos: m.keyStart, end: next ? next.keyStart : m.value.end, str: '' },
    )
  })
  return edits
}

/** Write a plan into the template's text; nothing else in the file changes. */
export function writePlan(text, plan) {
  const root = parseWithOffsets(text)
  const pageNodes = member(root, 'pages').value.items
  const edits = []
  for (const p of plan.pages) {
    const pageNode = pageNodes[p.index]
    const nodes = elementNodes(pageNode)
    for (const [id, animation] of p.elements) {
      const node = nodes.get(id)
      if (node) edits.push(...setMembers(text, node, [['animation', animation]]))
    }
    const fields = [
      ...(p.transition ? [['transition', p.transition]] : []),
      ...(p.advanceAfter !== undefined ? [['advanceAfter', p.advanceAfter]] : []),
    ]
    if (fields.length) edits.push(...setMembers(text, pageNode, fields))
  }
  for (const index of plan.strip ?? [])
    edits.push(...removeMembers(pageNodes[index], ['transition', 'advanceAfter']))
  edits.sort((a, b) => b.pos - a.pos)
  let out = text
  for (const e of edits) out = out.slice(0, e.pos) + e.str + out.slice(e.end ?? e.pos)
  return out
}

/** a stable number in [0, 1) for an id (FNV-1a) */
export function hash01(id) {
  let h = 0x811c9dc5
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h / 2 ** 32
}

/**
 * A share of templates, the same every run: a weighted draw by the id's hash that prefers
 * templates with pictures (cut-outs included) and several sections or pages.
 */
export function pickShare(templates, share) {
  if (share >= 1) return templates
  const weight = (t) => {
    let pictures = 0
    let sections = 0
    const walk = (els) => {
      for (const el of els ?? []) {
        if (el.type === 'image' && (el.role === 'picture' || !el.role)) pictures++
        if (el.role === 'section') sections++
        walk(el.children)
      }
    }
    for (const p of t.pages) walk(p.elements)
    return 1 + Math.min(4, pictures) + Math.min(4, Math.max(sections, t.pages.length - 1))
  }
  const keyed = templates.map((t) => ({ t, key: Math.pow(hash01(t.id), 1 / weight(t)) }))
  keyed.sort((a, b) => b.key - a.key)
  return keyed.slice(0, Math.round(templates.length * share)).map((k) => k.t)
}
