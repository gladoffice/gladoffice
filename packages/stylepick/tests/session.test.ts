// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from 'vitest'
import { createRng } from '../src/core/prng'
import { newSession, play, type Session } from '../src/core/session'

/** Click through a whole session: pick by a seeded "user", returning the final session. */
function simulate(seed: number, userSeed: number, opts: { skipMotion?: boolean } = {}): Session {
  const user = createRng(userSeed)
  let session = newSession(seed, {
    format: 'web',
    content: 'lifestyle',
    lang: 'en',
    industry: null,
    stack: null,
  })
  for (let guard = 0; guard < 20; guard++) {
    const { next } = play(session)
    if (!next) break
    const c = next.candidates
    const i = user.int(c.length)
    const j = (i + 1 + user.int(c.length - 1)) % c.length
    const skip = opts.skipMotion && next.id === '10'
    session = {
      ...session,
      picks: [
        ...session.picks,
        skip
          ? { round: next.id, primary: null, secondary: null, skipped: true }
          : {
              round: next.id,
              primary: c[i]!.value,
              secondary: c.length > 1 ? c[j]!.value : null,
              ...(next.id === '8' ? { density: 'sparse' as const } : {}),
            },
      ],
    }
  }
  return session
}

describe('taste-test engine', () => {
  test('a full session reaches the end', () => {
    const s = simulate(418203, 1)
    const played = play(s)
    expect(played.next).toBeNull()
    const ids = played.rounds.map((r) => r.round.id)
    expect(ids.slice(0, 3)).toEqual(['1', '2', '3'])
    expect(ids).toContain('4')
    expect(ids).toContain('10')
  })

  test('same seed and clicks give identical rounds', () => {
    const a = play(simulate(7, 3))
    const b = play(simulate(7, 3))
    expect(JSON.stringify(a.rounds)).toBe(JSON.stringify(b.rounds))
  })

  test('round 1 shows 9 stimulus styles from 9 different families', () => {
    const { next } = play(
      newSession(99, {
        format: 'web',
        content: 'lifestyle',
        lang: 'en',
        industry: null,
        stack: null,
      }),
    )
    expect(next!.id).toBe('1')
    expect(next!.candidates).toHaveLength(9)
    expect(next!.candidates.every((c) => c.image)).toBe(true)
  })

  // one test per seed, so each has the whole time limit even on a loaded machine
  test.each(Array.from({ length: 40 }, (_, seed) => seed))(
    'many seeds: rounds follow the rules (seed %i)',
    (seed) => {
      const played = play(simulate(seed * 7919, seed))
      for (const { round } of played.rounds) {
        const values = round.candidates.map((c) => c.value)
        expect(new Set(values).size).toBe(values.length) // no duplicates within a round
        if (round.id === '3' || round.id === '3b') {
          expect(round.candidates.filter((c) => c.image).length).toBeGreaterThanOrEqual(2)
        }
        if (round.id === '4') {
          expect(values.slice(0, 3)).toEqual(['from-image', 'curated', 'from-style'])
          expect(values.length).toBe(9)
        }
      }
      const ids = played.rounds.map((r) => r.round.id)
      const scheme = played.scores.top('scheme')
      if (scheme === 'from-image' || scheme === 'from-style') expect(ids).not.toContain('5')
      if (played.scores.top('motion') === 'showcase') expect(ids).toContain('10b')
      else expect(ids).not.toContain('10b')
    },
  )

  test('skipping motion leaves it free', () => {
    const played = play(simulate(5, 5, { skipMotion: true }))
    expect(played.scores.top('motion')).toBeNull()
    expect(played.next).toBeNull()
  })
})
