// SPDX-License-Identifier: Apache-2.0
// The deck worker of the round-trip harness (tools/roundtrip/README.md). run.mjs starts it
// under the checked checkout's own packages/pptx-artboard Vitest config; importPptx and
// savePptxOnto (the Slides editor's open and save onto the original) are that checkout's.
// Skipped unless RT_LIST names the files to run.
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { describe, it } from 'vitest'
import { unzipSync } from 'fflate'
import { digest } from '../../../../packages/pptx-artboard/tests/helpers/corpus-digest'
import { normalizeParts, packageCheck, pptxDiagramLoss, pptxSlideParts } from '../../checks.mjs'
import { randomOf } from '../random'
import { differences, editAtRandom } from '../slides-random'
import { keepSaved, passwordProtected, randomRuns, runList, timed } from '../worker-loop.mjs'

const repo = process.env.RT_REPO ?? ''
const MARKER = 'QZXV'

/* eslint-disable @typescript-eslint/no-explicit-any -- the checked checkout's modules are loaded by path */
type Any = any

/**
 * The first text box with text a user can type into (no field, no calculated value, not
 * locked, not drawn by the master or layout, not hidden): a
 * text box of its own first, else one in a group. A shape with both geometry and text
 * imports as a group of the shape and a text box and saves back as two shapes
 * (docs/spec/pptx-mapping.md, decision 6), which the shape counts would report.
 */
function findText(doc: Any): { page: number; el: Any; grouped: boolean } | null {
  // a locked element or a master's or layout's graphic is never editable on the slide
  const editable = (el: Any) => !el.locked && !el.master && !el.hidden
  const typable = (el: Any) =>
    editable(el) && el.type === 'text' && !el.field && !el.calc && el.text.trim()
  const nested = (el: Any): Any =>
    el.type === 'group'
      ? editable(el)
        ? (el.children.map(nested).find(Boolean) ?? null)
        : null
      : typable(el)
        ? el
        : null
  for (const [grouped, pick] of [
    [false, (el: Any) => (typable(el) ? el : null)],
    [true, nested],
  ] as const)
    for (const [page, p] of doc.pages.entries()) {
      const el = p.elements.map(pick).find(Boolean)
      if (el) return { page, el, grouped }
    }
  return null
}

/** The shape ids of the groups the edited box is in, outermost first (PptxSource). */
function editedShapeIds(doc: Any, source: Any, target: { page: number; el: Any }): number[] {
  const page = doc.pages[target.page]
  const from = source.pages[page.id]
  const path = (els: Any[]): Any[] | null => {
    for (const el of els) {
      if (el === target.el) return []
      const inner = el.type === 'group' ? path(el.children) : null
      if (inner) return [el, ...inner]
    }
    return null
  }
  return (path(page.elements) ?? []).flatMap((el, i) => {
    const ids = i === 0 ? from?.elements[el.id] : from?.children?.[el.id]
    return Array.isArray(ids) ? ids : []
  })
}

/** Types `text` at the start of the box, as replaceRange(el, 0, 0, text) does: into its first run. */
function typeAtStart(el: Any, text: string) {
  el.text = text + el.text
  const run = el.paragraphs?.[0]?.runs?.[0]
  if (run) run.text = text + run.text
}

async function roundTrip(pptx: Any, file: string) {
  const bytes = new Uint8Array(readFileSync(file))
  if (passwordProtected(bytes)) return { status: 'refused', reason: 'password-protected' }
  let opened: Any
  try {
    opened = await timed(pptx.importPptx(bytes))
  } catch (error) {
    const reason = String((error as Error)?.message ?? error)
    if (/timed out/.test(reason)) throw error
    return { status: 'refused', reason }
  }
  const original = normalizeParts(unzipSync(bytes))
  const saveOnto = async (doc: Any, snapshot: Any) =>
    (await timed(pptx.savePptxOnto(doc, { bytes, source: opened.source, snapshot }))).bytes
  let unchanged: string[]
  try {
    const out = await saveOnto(opened.doc, structuredClone(opened.doc))
    unchanged =
      out === bytes ? [] : packageCheck('pptx', original, normalizeParts(unzipSync(out)), {})
    keepSaved(file, 'unedited', out, unchanged)
  } catch (error) {
    unchanged = [`save failed: ${String((error as Error)?.message ?? error)}`]
  }
  // the edit starts from the deck as opened
  const { doc, source } = await timed(pptx.importPptx(bytes))
  opened.source = source
  const target = findText(doc)
  let edited: string[] | null = null
  if (target) {
    const snapshot = structuredClone(doc)
    typeAtStart(target.el, MARKER)
    let out: Uint8Array | undefined
    try {
      out = await saveOnto(doc, snapshot)
    } catch (error) {
      edited = [`save failed: ${String((error as Error)?.message ?? error)}`]
    }
    if (out) {
      const saved = normalizeParts(unzipSync(out))
      const part = pptxSlideParts(original)[target.page]
      // an edited diagram saves as its shapes; an unchanged diagram beside the edit stays
      const smartArtGone =
        target.grouped && part
          ? pptxDiagramLoss(original, part, editedShapeIds(doc, source, target))
          : () => false
      edited = packageCheck('pptx', original, saved, { edited: new Set(part ? [part] : []) })
        .map((problem) => {
          // a shape with text saves back as the shape and a text box (decision 6)
          const m = /^count changed: slides p:sp (\d+) → (\d+)$/.exec(problem)
          if (smartArtGone(problem))
            return 'by design: edited SmartArt saves as its shapes (pptx-mapping.md, SmartArt)'
          return target.grouped && m && Number(m[2]) === Number(m[1]) + 1
            ? 'by design: a shape with text saves as two shapes (pptx-mapping.md, decision 6)'
            : problem
        })
        .filter((problem, i, all) => all.indexOf(problem) === i)
      const xml = new TextDecoder().decode(saved[part] ?? new Uint8Array())
      if (!xml.includes(MARKER)) edited.push('edit missing: the slide part has no typed text')
      try {
        const again = (await timed(pptx.importPptx(out))).doc
        const lost = doc.pages.flatMap((page: Any, i: number) =>
          again.pages[i] && digest(again.pages[i]) === digest(page) ? [] : [i + 1],
        )
        if (again.pages.length !== doc.pages.length)
          edited.push(`slides changed: ${doc.pages.length} → ${again.pages.length}`)
        else if (lost.length) edited.push(`slides changed: content of ${lost.length} slide(s)`)
      } catch (error) {
        const reason = String((error as Error)?.message ?? error)
        if (/timed out/.test(reason)) throw error
        edited.push(`does not reopen: ${reason}`)
      }
      keepSaved(file, 'text', out, edited)
    }
  }
  /** edits, a save, more edits and a save onto that one, as an open deck is saved */
  const atRandom = async (seed: number) => {
    const random = randomOf(basename(file), seed)
    const { doc, source } = await timed(pptx.importPptx(bytes))
    const before = structuredClone(doc)
    let base = { bytes, source, snapshot: structuredClone(doc) }
    const did: string[] = []
    const problems = new Set<string>()
    for (let round = 0; round < 2; round++) {
      const now = editAtRandom(doc, random, pptx.text)
      if (!now.length) break
      did.push(...(round ? ['save'] : []), ...now)
      try {
        const saved = await timed(pptx.savePptxOnto(doc, base))
        base = { bytes: saved.bytes, source: saved.source, snapshot: structuredClone(doc) }
      } catch (error) {
        problems.add(`save failed: ${String((error as Error)?.message ?? error)}`)
        break
      }
      const parts = normalizeParts(unzipSync(base.bytes))
      for (const problem of packageCheck('pptx', original, parts, { edited: new Set() }))
        if (/^(malformed|missing target|unknown r:id|no content type|ids)/.test(problem))
          problems.add(problem)
      try {
        const again = (await timed(pptx.importPptx(base.bytes))).doc
        for (const problem of differences(before, doc, again, pptx.compare)) problems.add(problem)
      } catch (error) {
        problems.add(`does not reopen: ${String((error as Error)?.message ?? error)}`)
      }
      if (problems.size) break
    }
    keepSaved(file, `random-${seed}`, base.bytes, [...problems])
    return did.length ? { seed, did, problems: [...problems] } : null
  }
  const sequences: { seed: number; did: string[]; problems: string[] }[] = []
  for (const seed of randomRuns) {
    const sequence = await atRandom(seed)
    if (sequence) sequences.push(sequence)
  }
  return {
    status: 'opened',
    slides: doc.pages.length,
    // the edited box was in a group: a shape with text saves back as two shapes
    grouped: target?.grouped ?? null,
    unchanged,
    edits: {
      text: edited,
      ...(sequences.length
        ? { random: [...new Set(sequences.flatMap(({ problems }) => problems))] }
        : {}),
    },
    ...(randomRuns.length
      ? { sequences: sequences.filter(({ problems }) => problems.length) }
      : {}),
  }
}

describe.skipIf(!process.env.RT_LIST)('round-trip harness', () => {
  it('pptx files round-trip', { timeout: 0 }, async () => {
    const pptx: Any = {
      ...(await import(/* @vite-ignore */ `${repo}/packages/pptx-artboard/src/index.ts`)),
      compare: await import(
        /* @vite-ignore */ `${repo}/packages/pptx-artboard/src/save-compare.ts`
      ),
      text: await import(/* @vite-ignore */ `${repo}/packages/artboard/src/text/runs.ts`),
    }
    await runList('pptx', (file) => roundTrip(pptx, file))
  })
})
