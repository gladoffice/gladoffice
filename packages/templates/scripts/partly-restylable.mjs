// SPDX-License-Identifier: MIT
/**
 * Partly restylable templates (docs/spec/template-semantics.md, Visual styles): templates
 * whose decoration or texture is painted into a picture, so changing design items leaves
 * that part as it is. `partly-restylable.json` maps template id → reason, in id order.
 * Pure: the validator, the delivery import and the tests share it.
 */
import { pictureUses } from './picture-records.mjs'

/** Why the picture library leaves a picture out, when it is decoration (library-exclude.json) */
const DECORATION = /^(frame|texture|ornament):/

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

/**
 * The templates that use a picture the library leaves out as a frame, texture or ornament,
 * each with a reason naming the pictures.
 * @param {{ id: string, styles?: string[], pages: { elements: unknown[] }[] }[]} templates
 * @param {Record<string, string>} exclusions `assets/library-exclude.json`: picture → why
 * @returns {Record<string, string>}
 */
export function decorationPictureMarks(templates, exclusions) {
  const pictures = new Map()
  for (const [name, use] of pictureUses(templates)) {
    const why = exclusions[name]
    if (!why || !DECORATION.test(why)) continue
    for (const id of use.templates) {
      if (!pictures.has(id)) pictures.set(id, [])
      pictures.get(id).push(`${name} (${why})`)
    }
  }
  return Object.fromEntries(
    [...pictures.keys()]
      .sort(byCodePoint)
      .map((id) => [
        id,
        `decoration in a picture: ${pictures.get(id).sort(byCodePoint).join('; ')}`,
      ]),
  )
}

/**
 * Problems of the marks: an id that is no template, an empty reason, ids out of order, and
 * a template with a decoration picture (`decorationPictureMarks`) that is not marked.
 * @param {Record<string, unknown>} marks
 * @param {{ id: string, styles?: string[], pages: { elements: unknown[] }[] }[]} templates
 * @param {Record<string, string>} exclusions
 * @returns {string[]}
 */
export function checkPartlyRestylable(marks, templates, exclusions) {
  const errors = []
  const ids = new Set(templates.map((t) => t.id))
  const keys = Object.keys(marks)
  for (const id of keys) {
    if (!ids.has(id)) errors.push(`partly-restylable.json: ${id} is not a template`)
    if (typeof marks[id] !== 'string' || !marks[id].trim())
      errors.push(`partly-restylable.json: ${id} has no reason`)
  }
  if (keys.join('\n') !== [...keys].sort(byCodePoint).join('\n'))
    errors.push('partly-restylable.json: the ids are not in id order')
  for (const [name, use] of pictureUses(templates)) {
    const kind = DECORATION.exec(exclusions[name] ?? '')?.[1]
    if (!kind) continue
    for (const id of use.templates)
      if (!(id in marks))
        errors.push(
          `partly-restylable.json: ${id} uses ${name}, a ${kind} picture, and is not marked`,
        )
  }
  return errors
}

/**
 * The marks with `entries` (`[id, reason]`) added, a reason already there kept, in id order.
 * @param {Record<string, string>} marks
 * @param {[string, string][]} entries
 */
export function addMarks(marks, entries) {
  const out = { ...marks }
  let added = 0
  for (const [id, reason] of entries)
    if (!(id in out)) {
      out[id] = reason
      added++
    }
  return {
    marks: Object.fromEntries(
      Object.keys(out)
        .sort(byCodePoint)
        .map((id) => [id, out[id]]),
    ),
    added,
  }
}

/** `partly-restylable.json` as text: one template per line. */
export const serializeMarks = (marks) => `${JSON.stringify(marks, null, 2)}\n`
