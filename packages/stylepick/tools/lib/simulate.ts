// SPDX-License-Identifier: Apache-2.0
/** Click through a whole taste-test session with a seeded "user" (tests and tools). */
import { createRng } from '../../src/core/prng'
import {
  newSession,
  play,
  type ImageLookup,
  type Opening,
  type RoundId,
  type Session,
} from '../../src/core/session'

export function simulate(
  seed: number,
  userSeed: number,
  opening: Partial<Opening> = {},
  opts: {
    skip?: RoundId[]
    /** Rounds where the user presses "None of these, show others" before picking. */
    swap?: RoundId[]
    images?: ImageLookup
    available?: (style: string) => boolean
  } = {},
): Session {
  const user = createRng(userSeed)
  let session = newSession(seed, {
    format: 'web',
    content: 'lifestyle',
    lang: 'en',
    industry: null,
    stack: null,
    ...opening,
  })
  for (let guard = 0; guard < 20; guard++) {
    const { next } = play(session, opts.images, opts.available)
    if (!next) break
    if (next.canSkip && opts.skip?.includes(next.id)) {
      session = {
        ...session,
        picks: [
          ...session.picks,
          { round: next.id, primary: null, secondary: null, skipped: true },
        ],
      }
      continue
    }
    let c = next.candidates
    let swapped = false
    if (next.canSwap && opts.swap?.includes(next.id)) {
      const pending = {
        ...session,
        picks: [
          ...session.picks,
          { round: next.id, primary: null, secondary: null, swapped: true, pending: true },
        ],
      }
      const shown = play(pending, opts.images, opts.available).nextSwap
      if (shown?.length) {
        c = shown
        swapped = true
      }
    }
    const i = user.int(c.length)
    const j = (i + 1 + user.int(c.length - 1)) % c.length
    session = {
      ...session,
      picks: [
        ...session.picks,
        {
          round: next.id,
          primary: c[i]!.value,
          secondary: c.length > 1 ? c[j]!.value : null,
          ...(swapped ? { swapped: true } : {}),
          ...(next.id === '8' ? { density: 'medium' as const } : {}),
        },
      ],
    }
  }
  return session
}
