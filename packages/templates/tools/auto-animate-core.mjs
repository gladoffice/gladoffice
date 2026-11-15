// SPDX-License-Identifier: MIT
/**
 * Auto-animate for templates (AUTHORING.md, Auto-animate; docs/spec/editors.md,
 * Auto-animate): plans each page with the editor's own choreographer and writes the
 * `animation`, `transition` and `advanceAfter` members into the template's JSON text in
 * its own formatting. Used by tools/auto-animate.mjs and the tests.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { autoAnimate } from '../../artboard/src/animation/auto.ts'
import { choreograph, gateHash, splitEffects } from '../../artboard/src/animation/choreograph.ts'
import { familySlots } from '../../artboard/src/animation/families.ts'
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
export function elementNodes(pageNode) {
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

/**
 * The edits that take members away with the spacing before them. Neighbouring members go
 * as one run, so no two edits overlap (a run at the start goes up to the member after it).
 */
function removeMembers(obj, keys) {
  const edits = []
  const all = obj.members
  for (let i = 0; i < all.length; i++) {
    if (!keys.includes(all[i].key)) continue
    let j = i
    while (j + 1 < all.length && keys.includes(all[j + 1].key)) j++
    const previous = all[i - 1]
    const next = all[j + 1]
    edits.push(
      previous
        ? { pos: previous.value.end, end: all[j].value.end, str: '' }
        : { pos: all[i].keyStart, end: next ? next.keyStart : all[j].value.end, str: '' },
    )
    i = j
  }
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

// ── auto-animate v2 (docs/spec/motion.md, 7): the family choreographer

/**
 * What v2 needs besides the template: each style's stylepick taxonomy category and which
 * pictures are cut-outs (the picture library).
 */
export function loadMotionContext(root = join(import.meta.dirname, '..', '..')) {
  const styles = JSON.parse(readFileSync(join(root, 'stylepick', 'data', 'styles.json'), 'utf8'))
  const categories = new Map(styles.map((st) => [st.id, st.category]))
  const library = JSON.parse(
    readFileSync(join(root, 'templates', 'assets', 'library.json'), 'utf8'),
  ).pictures
  return {
    styleIds: styles.map((st) => st.id),
    categoryOf: (id) => categories.get(id),
    cutout: (src) => !!library[src]?.cutout,
    subject: (src) => `${library[src]?.subject ?? ''} ${library[src]?.subjectSentence ?? ''}`,
  }
}

/** does a plan move layers by depth (a camera, scroll parallax, a parallax push) */
export const hasParallax = (plan, later = false) =>
  !plan.skip && (later ? plan.depthMotion.intended : plan.depthMotion.written)

/**
 * The parallax share (7.6): in each animated category, at least a third (34 %) of the
 * animated templates with a picture of a quarter of a page or more get parallax: those
 * with cut-outs first, then the families that list parallax among their fits, then the
 * rest, each by ascending gate hash. Counted on what the plans intend (a parallax push
 * plays as a push until it is built). Websites count the hover-only ones with pictures
 * too, so a third of all picture websites scroll-parallax (7.14). Drawn over all the templates given (a `--family`
 * run still passes them all), so it is the same set on every run. Returns the ids.
 */
export function parallaxSet(templates, ctx, registered) {
  const byCategory = new Map()
  /** picture websites that only hover: they count towards the share but never parallax (7.14) */
  const hoverOnly = new Map()
  for (const t of templates) {
    const none = choreograph(t, { ...ctx, registered, parallax: false })
    if (!none.skip && none.mode === 'web' && none.level === 'hover' && none.pictured)
      hoverOnly.set(t.category, (hoverOnly.get(t.category) ?? 0) + 1)
    if (none.skip || !['full', 'intro'].includes(none.level) || !none.pictured) continue
    const open = choreograph(t, { ...ctx, registered, parallax: true })
    const rank = open.cutouts ? 0 : familySlots(open.family).parallax ? 1 : 2
    const list = byCategory.get(t.category) ?? []
    list.push({
      id: t.id,
      rank,
      h: gateHash(t.id),
      free: hasParallax(none, true),
      can: hasParallax(open, true),
    })
    byCategory.set(t.category, list)
  }
  const out = new Set()
  for (const [category, list] of byCategory) {
    list.sort((a, b) => a.rank - b.rank || a.h - b.h)
    const need = Math.ceil((list.length + (hoverOnly.get(category) ?? 0)) * 0.34)
    let have = list.filter((x) => x.free).length
    for (const x of list)
      if (!x.free && x.can && (x.rank === 0 || have < need)) {
        out.add(x.id)
        have++
      }
  }
  return out
}

/**
 * v2's plan for a template; `parallax` is the set from `parallaxSet`
 */
export function planTemplateV2(
  t,
  ctx,
  { parallax, registered } = /** @type {{ parallax?: Set<string>, registered?: unknown }} */ ({}),
) {
  return choreograph(t, {
    ...ctx,
    ...(registered ? { registered } : {}),
    ...(parallax ? { parallax: parallax.has(t.id) } : {}),
  })
}

/** the edits that set, replace and remove an object's members in one go */
export function changeMembers(text, obj, set, remove) {
  const edits = []
  const keys = set.map(([k]) => k)
  const gone = remove.filter((k) => member(obj, k) && !keys.includes(k))
  if (set.length) edits.push(...setMembers(text, obj, set))
  if (gone.length) edits.push(...removeMembers(obj, gone))
  return edits
}

/** Write a v2 plan into the template's text; nothing else in the file changes. */
export function writePlanV2(text, plan) {
  if (plan.skip) return text
  const root = parseWithOffsets(text)
  const pageNodes = member(root, 'pages').value.items
  const edits = []
  for (const p of plan.pages) {
    const pageNode = pageNodes[p.index]
    const nodes = elementNodes(pageNode)
    const ids = new Set([
      ...p.elements.keys(),
      ...p.cleared,
      ...p.depth.keys(),
      ...(p.links?.keys() ?? []),
    ])
    for (const id of ids) {
      const node = nodes.get(id)
      if (!node) continue
      const list = p.elements.get(id) ?? []
      const set = []
      const remove = []
      // an entrance as `animation`, loops, hovers and scroll effects in `animations` (7.10)
      const { animation, animations } = splitEffects(list)
      if (animation) set.push(['animation', animation])
      else remove.push('animation')
      if (animations.length) set.push(['animations', animations])
      else remove.push('animations')
      if (p.depth.has(id)) set.push(['depth', p.depth.get(id)])
      // a link to the screen a button, card or row opens (7.13); never one it has
      if (p.links?.has(id) && !member(node, 'link')) set.push(['link', p.links.get(id)])
      edits.push(...changeMembers(text, node, set, remove))
    }
    const set = []
    const remove = []
    for (const key of ['transition', 'advanceAfter', 'camera']) {
      if (p[key] === null) remove.push(key)
      else if (p[key] !== undefined) set.push([key, p[key]])
    }
    edits.push(...changeMembers(text, pageNode, set, remove))
  }
  if (plan.level !== 'none') edits.push(...changeMembers(text, root, [['motion', plan.motion]], []))
  edits.sort((a, b) => b.pos - a.pos || (b.end ?? b.pos) - (a.end ?? a.pos))
  let out = text
  for (const e of edits) out = out.slice(0, e.pos) + e.str + out.slice(e.end ?? e.pos)
  return out
}
