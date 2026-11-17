// SPDX-License-Identifier: Apache-2.0
/**
 * Filling the picture slots of Dot's T deliveries (packages/templates/IMPORT.md, Package T,
 * Picture slots): the best library picture for each slot, never twice in one template, the
 * template wired to it, and the AI-picture briefs queued with the library picture that
 * stands in for them meanwhile. Pure.
 */
import { pictureFrames } from './delivery.mjs'

/** below this share of the query's words, a library pick is weak (listed for review) */
const WEAK_MATCH = 0.5

/**
 * The best of `candidates` (the search's hits for the slot, best first) for `slot`: the
 * words of its query, then its kind (photo, illustration, cut-out), the template's styles
 * and its quiet side for text. A picture `inTemplate` already uses is never taken; one the
 * batch already uses only when nothing else fits. Returns `{ pick, match, weak }`, or null
 * when no candidate is left.
 */
export function choosePicture(
  slot,
  candidates,
  { inTemplate = new Set(), inBatch = new Set(), styles = [] } = {},
) {
  let best = null
  candidates.forEach((c, rank) => {
    if (inTemplate.has(c.id)) return
    let score = c.match * 10 - rank * 0.02
    if (slot.cutout) score += c.kind === 'cut-out' ? 3 : -2
    else if (c.kind === 'cut-out') score -= 3
    else if (c.kind === slot.kind) score += 2
    if (slot.textSide && slot.textSide !== 'none' && c.textSide === slot.textSide) score += 1
    if ((c.styles ?? []).some((s) => styles.includes(s))) score += 1
    if (inBatch.has(c.id)) score -= 4
    if (!best || score > best.score) best = { c, score }
  })
  if (!best) return null
  return { pick: best.c, match: best.c.match, weak: best.c.match < WEAK_MATCH }
}

/** The query the library is searched with for a slot, and the frame's aspect. */
export const slotQuery = (key, slot) => ({
  key,
  query: String(slot.query ?? '').trim(),
  aspect:
    Array.isArray(slot.frame) && slot.frame[1] ? slot.frame[0] / slot.frame[1] : (slot.aspect ?? 1),
  kind: slot.kind,
})

/**
 * Fills a delivered template's slots. `hits` maps `<template>/<asset>` to the search's
 * candidates; `size(name)` gives a library picture's `{ width, height }` (its manifest
 * record); `inBatch` collects the pictures the batch has used so far. Returns the wired
 * template (a copy), one fill record per slot and the AI-picture queue entries.
 */
export function wireSlots(delivered, hits, { size, inBatch = new Set(), batch, now = new Date() }) {
  const t = structuredClone(delivered.template)
  const bySlot = new Map(delivered.slots.map((s) => [s.asset, s]))
  const inTemplate = new Set()
  const fills = []
  const queue = []
  const chosen = new Map()
  for (const f of pictureFrames(t)) {
    const slot = bySlot.get(f.asset)
    if (!slot) continue
    let pick = chosen.get(f.asset)
    if (!pick) {
      pick = choosePicture(slot, hits[`${t.id}/${f.asset}`] ?? [], {
        inTemplate,
        inBatch,
        styles: t.styles ?? [],
      })
      chosen.set(f.asset, pick)
      const fill = {
        template: t.id,
        page: slot.page ?? f.page,
        element: slot.element ?? f.element,
        slot: f.asset,
        fill: slot.fill,
        kind: slot.kind,
        cutout: !!slot.cutout,
        query: slot.query,
        picture: pick?.pick.id ?? null,
        match: pick ? Math.round(pick.match * 100) / 100 : 0,
        weak: pick ? pick.weak : true,
        standIn: slot.fill === 'generate',
      }
      fills.push(fill)
      if (pick) {
        inTemplate.add(pick.pick.id)
        inBatch.add(pick.pick.id)
      }
      if (slot.fill === 'generate')
        queue.push({
          key: `${t.id}/${f.asset}`,
          batch,
          template: t.id,
          page: fill.page,
          element: fill.element,
          holder: slot.holder ?? f.field,
          slot: f.asset,
          frame: slot.frame,
          aspect: slot.aspect,
          orientation: slot.orientation,
          kind: slot.kind,
          cutout: !!slot.cutout,
          textSide: slot.textSide ?? 'none',
          query: slot.query,
          brief: slot.brief,
          palette: slot.palette ?? [],
          standIn: fill.picture,
          queuedAt: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
        })
    }
    if (!pick) continue
    f.holder.src = `asset:${pick.pick.id}`
    if (f.field === 'image') {
      const s = size(pick.pick.id) ?? { width: pick.pick.width, height: pick.pick.height }
      if (s?.width && s?.height)
        f.holder.naturalAspect = Math.round((s.width / s.height) * 10000) / 10000
    }
  }
  return { template: t, fills, queue }
}

/**
 * The AI-picture queue (one JSON object a line) with `entries` added: an entry whose key
 * (`<template>/<slot>`) is already there replaces the old line in place.
 */
export function mergeQueue(text, entries) {
  const lines = String(text ?? '')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l))
  const at = new Map(lines.map((l, i) => [l.key, i]))
  for (const e of entries) {
    if (at.has(e.key)) lines[/** @type {number} */ (at.get(e.key))] = e
    else {
      at.set(e.key, lines.length)
      lines.push(e)
    }
  }
  return lines.map((l) => JSON.stringify(l)).join('\n') + (lines.length ? '\n' : '')
}

/**
 * The tracked list of stand-ins (`tools/dot-templates/ai-stand-ins.json`): template →
 * `<page>/<element>` → the library picture standing in for a generated one and the slot
 * it fills. A later generation replaces the picture and removes the entry. The entries of
 * `ids` (the templates this import writes) are replaced by the queue's.
 */
export function withStandIns(list, queue, ids = []) {
  const out = structuredClone(list ?? {})
  for (const id of ids) delete out[id]
  for (const q of queue) {
    if (!q.standIn) continue
    out[q.template] ??= {}
    out[q.template][`${q.page}/${q.element}`] = { standIn: q.standIn, slot: q.slot, batch: q.batch }
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)))
}
