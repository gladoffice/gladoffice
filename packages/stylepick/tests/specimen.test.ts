// SPDX-License-Identifier: Apache-2.0
/**
 * Design SPEC section 15, control variables: within a round, cards differ only on the round's
 * dimension. Checked over many simulated sessions with the real stimulus manifest, including
 * "show others" sets, round 3b and the layout round's density switch.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { play, type Candidate, type Round } from '../src/core/session'
import { candidateSpec, flatSpec, VARIES_WITH, type SpecimenContext } from '../src/core/specimen'
import { stimulusLookups, type StimulusEntry } from '../src/core/stimuli'
import { ROOT } from '../tools/lib/data'
import { loadFragments } from '../tools/lib/fragments'
import { simulate } from '../tools/lib/simulate'

const map = loadFragments(ROOT)
const swatchOf = (id: string) => map.get(`en/style/${id}`)?.swatch ?? null
const finishOf = (id: string) => map.get(`en/style/${id}`)?.finish ?? null
const manifest = JSON.parse(readFileSync(join(ROOT, 'stimuli/manifest.json'), 'utf8')) as {
  id: string
  status: string
  palette: { hex: string }[]
  leftZoneL: number
}[]
// As on the site: only accepted pictures are shown.
const entries: StimulusEntry[] = manifest
  .filter((e) => e.status === 'accepted')
  .map((e) => ({
    id: e.id,
    palette: e.palette.map((p) => p.hex),
    leftZoneL: e.leftZoneL,
  }))
const stimuli = stimulusLookups(entries, swatchOf)

function differing(round: Round, cards: Candidate[], ctx: SpecimenContext): string[] {
  const out = new Set<string>()
  const specs = cards.map((c) => flatSpec(candidateSpec(round, c, ctx)))
  if (round.dimension === 'layout')
    for (const density of ['sparse', 'dense'] as const)
      specs.push(flatSpec(candidateSpec(round, cards[0]!, ctx, { density })))
  const first = specs[0]!
  for (const s of specs.slice(1))
    for (const k of new Set([...Object.keys(first), ...Object.keys(s)]))
      if (first[k] !== s[k]) out.add(k)
  return [...out]
}

describe('quiz cards vary only on the round dimension', () => {
  // Every other run presses "show others" in each round that allows it.
  const SWAP = ['1', '2', '3', '3b', '4', '5', '6', '7', '9'] as const
  const runs = Array.from({ length: 24 }, (_, i) => ({ seed: 1009 * (i + 1), user: i + 1 }))
  for (const { seed, user } of runs) {
    test(`seed ${seed}, user ${user}`, () => {
      const session = simulate(
        seed,
        user,
        {},
        {
          images: stimuli.images,
          available: stimuli.pictured,
          ...(user % 2 ? { swap: [...SWAP] } : {}),
        },
      )
      const played = play(session, stimuli.images, stimuli.pictured)
      const ctx: SpecimenContext = {
        lang: 'en',
        temperament: played.scores.profileVector(),
        swatchOf,
        finishOf,
        stimuli,
      }
      expect(played.rounds.length).toBeGreaterThan(8)
      if (user % 2) expect(played.rounds.some((r) => r.swapCandidates?.length)).toBe(true)
      for (const r of played.rounds) {
        const allowed = new Set(VARIES_WITH[r.round.dimension])
        for (const set of [r.round.candidates, r.swapCandidates ?? []]) {
          if (set.length < 2) continue
          const extra = differing(r.round, set, ctx).filter((k) => !allowed.has(k))
          expect(extra, `round ${r.round.id} (${r.round.dimension})`).toEqual([])
        }
      }
    })
  }
})

describe('cards in a round are distinguishable', () => {
  test('each candidate changes something', () => {
    const session = simulate(4242, 7, {}, { images: stimuli.images, available: stimuli.pictured })
    const played = play(session, stimuli.images, stimuli.pictured)
    const ctx: SpecimenContext = {
      lang: 'en',
      temperament: played.scores.profileVector(),
      swatchOf,
      finishOf,
      stimuli,
    }
    for (const r of played.rounds) {
      if (r.round.dimension === 'signature') continue
      const keys = r.round.candidates.map((c) =>
        JSON.stringify(flatSpec(candidateSpec(r.round, c, ctx))),
      )
      // Colour candidates may coincide after gamut mapping; everything else must not.
      if (!['tone', 'hue', 'ink', 'curated', 'scheme'].includes(r.round.dimension))
        expect(new Set(keys).size, `round ${r.round.id}`).toBe(keys.length)
    }
  })
})
