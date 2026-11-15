// SPDX-License-Identifier: MIT
/**
 * Looks out of styles (docs/spec/template-semantics.md, Styles and looks): a template's
 * `styles` keep the picker's styles, its `looks` take GladOffice's own layout and visual
 * descriptors. `map` is stylepick's `data/template-id-map.json` (id → `{ kind: 'look' }`,
 * `{ kind: 'alias', to }` or `{ kind: 'style' }`). Used by tools/split-looks.mjs, the
 * delivery import and src/split-looks.test.ts.
 */
import { member, parseWithOffsets } from './infer-roles-core.mjs'
import { formatArrayLike, setMember } from './delivery/jobs-core.mjs'

/**
 * `ids` (a template's `styles`) as `{ styles, looks }`: an old spelling (`aliases`, from
 * styles/aliases.json) and then a map alias become their id, a look goes to `looks` (after
 * the `looks` already there), the rest stays; order kept, no duplicates.
 * @param {string[]} ids
 * @param {Record<string, { kind: string, to?: string }>} map
 * @param {Record<string, string>} [aliases]
 * @param {string[]} [looks]
 */
export function splitIds(ids, map, aliases = {}, looks = []) {
  const styles = []
  const out = [...new Set(looks)]
  for (const given of ids) {
    let id = aliases[given] ?? given
    if (map[id]?.kind === 'alias') id = /** @type {string} */ (map[id].to)
    const list = map[id]?.kind === 'look' ? out : styles
    if (!list.includes(id)) list.push(id)
  }
  return { styles, looks: out }
}

const same = (a, b) => JSON.stringify(a ?? []) === JSON.stringify(b ?? [])

/**
 * A template's JSON text with its looks split out of `styles` (splitIds), in the file's
 * own formatting: `looks` right after `styles`; when no style is left, `looks` takes the
 * place of `styles`. Nothing else changes; the same text when there is nothing to split.
 */
export function splitTemplateText(text, map, aliases = {}) {
  const t = JSON.parse(text)
  if (!Array.isArray(t.styles)) return text
  const next = splitIds(t.styles, map, aliases, t.looks ?? [])
  if (same(next.styles, t.styles) && same(next.looks, t.looks)) return text
  let out = text
  if (next.styles.length) {
    out = setMember(out, [], 'styles', next.styles)
    if (next.looks.length)
      out = setMember(out, [], 'looks', next.looks, { after: 'styles', like: 'styles' })
    return out
  }
  if (t.looks) return removeMember(setMember(out, [], 'looks', next.looks), 'styles')
  // `looks` replaces `styles`, key and value
  const root = parseWithOffsets(out)
  const m = member(root, 'styles')
  const str = formatArrayLike(out, m.value, next.looks)
  return `${out.slice(0, m.keyStart)}"looks"${out.slice(m.keyEnd, m.valueStart)}${str}${out.slice(m.value.end)}`
}

/** The top-level member `key` removed from a JSON text, with its separator. */
function removeMember(text, key) {
  const root = parseWithOffsets(text)
  const at = root.members.findIndex((m) => m.key === key)
  if (at < 0) return text
  const m = root.members[at]
  const next = root.members[at + 1]
  if (next) return text.slice(0, m.keyStart) + text.slice(next.keyStart)
  const prev = root.members[at - 1]
  return prev ? text.slice(0, prev.value.end) + text.slice(m.value.end) : text
}

/**
 * The look vocabulary from the shared one: the map's looks with their rows of
 * styles/styles.json (`{ id, group, en, zh }`) and, per language, their names of
 * styles/i18n. Throws when a look has no row there.
 * @param {Record<string, { kind: string }>} map
 * @param {{ id: string, group: string, en: string, zh: string }[]} rows
 * @param {Record<string, Record<string, string[]>>} names
 */
export function lookVocabulary(map, rows, names) {
  const ids = Object.keys(map)
    .filter((id) => map[id].kind === 'look')
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  const byId = new Map(rows.map((r) => [r.id, r]))
  const missing = ids.filter((id) => !byId.has(id))
  if (missing.length)
    throw new Error(`looks without a row in the vocabulary: ${missing.join(', ')}`)
  return {
    rows: ids.map((id) => {
      const { group, en, zh } =
        /** @type {{ id: string, group: string, en: string, zh: string }} */ (byId.get(id))
      return { id, group, en, zh }
    }),
    names: Object.fromEntries(
      Object.entries(names).map(([lang, table]) => [
        lang,
        Object.fromEntries(ids.filter((id) => table[id]).map((id) => [id, table[id]])),
      ]),
    ),
  }
}

/** looks.json's text: one row per line, as styles/styles.json */
export const serializeRows = (rows) => `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`

/** an i18n file's text: one id per line, as styles/i18n */
export const serializeNames = (table) =>
  `{\n${Object.entries(table)
    .map(
      ([id, terms]) => `${JSON.stringify(id)}:[${terms.map((t) => JSON.stringify(t)).join(', ')}]`,
    )
    .join(',\n')}\n}\n`
