// SPDX-License-Identifier: Apache-2.0
// Saving onto the original: a kept shape is read again before it goes into the file
// (docs/spec/pptx-mapping.md, A changed shape keeps its own XML, Read back).
import { parseSlideFromArchive, type OpenedPptx } from '@gladoffice/pptx-engine'
import { same } from './save-compare'

/** what the shapes do not share, and what is checked or moved on its own: the texts (`carryText`)
 * and the box (`moveFrame`) */
const APART = new Set(['id', 'nvId', 'name', 'descr', 'anchor', 'transform', 'paragraphs'])

type Model = Record<string, unknown> | undefined
type Four = [kept: unknown, opened: unknown, was: unknown, now: unknown]
const every = (models: Four, check: (...values: Four) => boolean) =>
  models.every((m) => !m || typeof m === 'object') &&
  [...new Set(models.flatMap((m) => Object.keys(m ?? {})))].every((key) =>
    check(...(models.map((m) => (m as Model)?.[key]) as Four)),
  )

/** a property that was changed: each part of it as asked, or as it was where nothing was asked. One
 * the file has under a "none" (the corners of an outline without a colour) shows up with it. */
const took = (...[kept, opened, was, now]: Four): boolean =>
  same(kept, now) ||
  (same(was, now) && same(kept, opened)) ||
  (!!kept &&
    !!now &&
    every([kept, opened, was, now], (...v) => (!opened && v[3] === undefined) || took(...v)))

/**
 * Whether the shape `kept` says to the engine what it should: what differs between `was` and
 * `now`, the shape as the export writes it, and in all else what `opened` said.
 */
export function readsBack(
  { opened: deck, index }: { opened: OpenedPptx; index: number },
  ...shapes: [kept: string, opened: string, was: string, now: string]
): boolean {
  const { archive } = deck
  const { path, bodyPrefix, bodySuffix } = deck.deck.slides[index]!
  const own = archive.entries.get(path)!
  archive.entries.set(path, new TextEncoder().encode(bodyPrefix + shapes.join('') + bodySuffix))
  const read = parseSlideFromArchive(archive, path)?.elements ?? []
  archive.entries.set(path, own)
  if (read.length !== shapes.length) return false
  // `<a:noFill/>` says to a shape without a style what no fill does
  const says = (k: string, v: { type?: string } | null) =>
    APART.has(k) || v?.type === 'none' ? undefined : v
  const models = read.map((el) => JSON.parse(JSON.stringify(el, says)) as Model)
  return every(models as Four, (kept, opened, was, now) =>
    same(was, now) ? same(kept, opened) : took(kept, opened, was, now),
  )
}
