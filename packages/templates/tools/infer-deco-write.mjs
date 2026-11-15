// SPDX-License-Identifier: MIT
/**
 * Writes decoration kinds into a template's JSON text without reformatting it
 * (docs/spec/template-semantics.md, Decoration inference): `deco` and `ornamentKind` go
 * right after the element's "id" in the file's own spacing; nothing else changes.
 * Used by tools/infer-deco.mjs and the tests.
 */
import { DECO_CONFIDENT, inferTemplateDeco } from './infer-deco-core.mjs'
import { insertion, member, parseWithOffsets } from './infer-roles-core.mjs'

/** every element object of a page node, by id */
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

/**
 * Set the decoration kinds of the listed elements: `pages` is
 * [{ index, elements: Map<id, { deco, ornamentKind? } | null> }]; a value is written (in
 * place of a different one), and null takes the element's kind away. Elements not listed
 * keep theirs; an element with a role is never given one.
 */
export function writeDeco(text, pages) {
  const root = parseWithOffsets(text)
  const pageNodes = member(root, 'pages').value.items
  const edits = []
  for (const { index, elements } of pages) {
    const nodes = elementNodes(pageNodes[index])
    for (const [id, want] of elements) {
      const node = nodes.get(id)
      if (!node) continue
      if (want && member(node, 'role')) continue
      const target = want
        ? { deco: want.deco, ...(want.ornamentKind ? { ornamentKind: want.ornamentKind } : {}) }
        : {}
      const have = Object.fromEntries(
        ['deco', 'ornamentKind'].flatMap((k) => {
          const m = member(node, k)
          return m ? [[k, m.value.value]] : []
        }),
      )
      if (JSON.stringify(have) === JSON.stringify(target)) continue
      // replace what differs in place, add what is missing, take away what is not wanted
      const add = []
      for (const k of ['deco', 'ornamentKind']) {
        const m = member(node, k)
        if (m && target[k] !== undefined && m.value.value !== target[k])
          edits.push({ pos: m.value.start, end: m.value.end, str: JSON.stringify(target[k]) })
        else if (!m && target[k] !== undefined) add.push([k, target[k]])
      }
      const gone = node.members.filter(
        (m) => (m.key === 'deco' || m.key === 'ornamentKind') && target[m.key] === undefined,
      )
      edits.push(...removal(node, gone))
      if (add.length) {
        // after "deco" when it stays, else right after "id"
        const deco = member(node, 'deco')
        if (add[0][0] === 'ornamentKind' && deco && !gone.includes(deco)) {
          const colon = text.slice(deco.keyEnd, deco.valueStart)
          const i = node.members.indexOf(deco)
          const next = node.members[i + 1]
          const sep = next
            ? text.slice(deco.value.end, next.keyStart)
            : text.slice(node.members[i - 1].value.end, deco.keyStart)
          const pair = `"ornamentKind"${colon}${JSON.stringify(add[0][1])}`
          edits.push(
            next
              ? { pos: next.keyStart, str: pair + sep }
              : { pos: deco.value.end, str: sep + pair },
          )
        } else edits.push(insertion(text, node, add))
      }
    }
  }
  edits.sort((a, b) => b.pos - a.pos)
  let out = text
  for (const e of edits) out = out.slice(0, e.pos) + e.str + out.slice(e.end ?? e.pos)
  return out
}

/** the edits that take members out of an object with the spacing around them */
function removal(obj, gone) {
  const edits = []
  const at = new Set(gone.map((m) => obj.members.indexOf(m)))
  for (let i = 0; i < obj.members.length; i++) {
    if (!at.has(i)) continue
    let j = i
    while (at.has(j + 1)) j++
    const first = obj.members[i]
    const last = obj.members[j]
    const next = obj.members[j + 1]
    const previous = obj.members[i - 1]
    edits.push(
      next
        ? { pos: first.keyStart, end: next.keyStart, str: '' }
        : { pos: previous ? previous.value.end : first.keyStart, end: last.value.end, str: '' },
    )
    i = j
  }
  return edits
}

/** "<deco>[/<ornamentKind>]" or null → the value writeDeco takes */
export function parseDecision(value) {
  if (value === null) return null
  const [deco, ornamentKind] = String(value).split('/')
  return { deco, ...(ornamentKind ? { ornamentKind } : {}) }
}

/**
 * What to write for a template: for each page, the kinds of its elements without one,
 * where the inference is confident or `decisions` (keyed "<template>/<page>/<element>")
 * decide. With `authored` (the template from before automatic annotation), kinds that are
 * not in it are inferred again and kinds that are in it are kept.
 * @param {any} t
 * @param {{ asset?: (src: string) => any, decisions?: Record<string, string | null>, authored?: any }} [options]
 */
export function planDeco(t, { asset, decisions = {}, authored } = {}) {
  const sourcePages = new Map((authored?.pages ?? []).map((p) => [p.id, p]))
  const authoredKind = (page, id) => {
    if (!authored) return undefined
    /** @type {Record<string, any> | undefined} */
    let found
    const visit = (els) => {
      for (const el of els ?? []) {
        if (el.id === id) found = el
        else if (el.type === 'group') visit(el.children)
      }
    }
    visit(sourcePages.get(page.id)?.elements)
    return found
  }
  // a refresh infers from the template without the kinds it is about to replace
  const base = authored ? structuredClone(t) : t
  if (authored)
    for (const page of base.pages) {
      const visit = (els) => {
        for (const el of els) {
          const source = authoredKind(page, el.id)
          if (source?.deco === undefined) {
            delete el.deco
            delete el.ornamentKind
          } else {
            el.deco = source.deco
            if (source.ornamentKind) el.ornamentKind = source.ornamentKind
            else delete el.ornamentKind
          }
          if (el.type === 'group') visit(el.children)
        }
      }
      visit(page.elements)
    }
  const inferred = inferTemplateDeco(base, asset)
  return inferred.map(({ index, elements: results }) => {
    const page = base.pages[index]
    const elements = new Map()
    const visit = (els) => {
      for (const el of els) {
        const key = `${t.id}/${page.id}/${el.id}`
        const r = results.get(el.id)
        if (authored) {
          // kept from the source, or decided, or inferred again, or none
          if (el.deco !== undefined)
            elements.set(el.id, { deco: el.deco, ornamentKind: el.ornamentKind })
          else if (key in decisions) elements.set(el.id, parseDecision(decisions[key]))
          else if (r?.deco && r.confidence >= DECO_CONFIDENT) elements.set(el.id, r)
          else elements.set(el.id, null)
        } else if (el.deco === undefined && !el.role) {
          if (key in decisions) {
            const d = parseDecision(decisions[key])
            if (d) elements.set(el.id, d)
          } else if (r?.deco && r.confidence >= DECO_CONFIDENT) elements.set(el.id, r)
        }
        if (el.type === 'group') visit(el.children)
      }
    }
    visit(page.elements)
    return { index, elements }
  })
}
