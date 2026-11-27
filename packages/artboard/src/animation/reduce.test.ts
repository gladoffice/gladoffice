// SPDX-License-Identifier: Apache-2.0
// The motion policy of websites and apps (docs/spec/motion.md, 9.27).
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  motionLevel,
  policyLevel,
  policyMotionLevel,
  policyTimeline,
  reduceTimeline,
} from './reduce'
import type { Step, Timeline } from './timeline'

const step = (id: string, over: Partial<Step> = {}): Step => ({
  id,
  effect: 'fade',
  duration: 400,
  delay: 0,
  kind: 'entrance',
  rm: 'fade',
  kf: [
    { o: 0, opacity: 0 },
    { o: 1, opacity: 1 },
  ],
  ...over,
})

/** a page with a scroll scrub, a shader background, an axis lens and a parallax */
const page = (): Timeline => ({
  auto: [step('hero'), step('lensed', { lens: { axes: {} } as unknown as Step['lens'] })],
  clicks: [],
  loops: [step('bg', { kind: 'loop', gl: { preset: 'aurora' } as unknown as Step['gl'] })],
  hover: [step('lensed', { kind: 'hover', lens: { axes: {} } as unknown as Step['lens'] })],
  scroll: [step('pic', { kind: 'scroll', add: true })],
  scrub: [step('band', { kind: 'scroll' })],
  pins: [{ id: 'band', top: 0, height: 900, d: 0, dv: 1, below: [] }],
})

describe('the motion policy (docs/spec/motion.md, 9.27)', () => {
  it('never is off, always is full, system follows prefers-reduced-motion', () => {
    for (const reduce of [false, true]) {
      expect(policyLevel('never', reduce)).toBe('off')
      expect(policyLevel('always', reduce)).toBe('full')
    }
    expect(policyLevel('system', false)).toBe('full')
    expect(policyLevel('system', true)).toBe('reduced')
    // a document without a policy follows the system
    expect(policyLevel(undefined, true)).toBe('reduced')
    expect(policyLevel(undefined, false)).toBe('full')
  })

  it("the policy's level keeps or drops scroll, shader and lens steps", () => {
    const plays = (t: Timeline) => ({
      scroll: !!(t.scroll?.length || t.scrub?.length || t.pins?.length),
      shader: (t.loops ?? []).some((s) => s.gl),
      lens: [...t.auto, ...(t.hover ?? [])].some((s) => s.lens),
      loops: !!t.loops?.length,
    })
    const all = { scroll: true, shader: true, lens: true, loops: true }
    const none = { scroll: false, shader: false, lens: false, loops: false }
    for (const reduce of [false, true]) {
      // always plays everything, also where the visitor asks for less motion
      expect(plays(reduceTimeline(page(), policyLevel('always', reduce)))).toEqual(all)
      // never plays none of it, also where the visitor's system allows motion
      expect(plays(reduceTimeline(page(), policyLevel('never', reduce)))).toEqual(none)
    }
    expect(plays(reduceTimeline(page(), policyLevel('system', false)))).toEqual(all)
    expect(plays(reduceTimeline(page(), policyLevel('system', true)))).toEqual(none)
  })

  it('hover only is off as never, and its page keeps the hover group', () => {
    for (const reduce of [false, true]) expect(policyLevel('hover-only', reduce)).toBe('off')
    const t = policyTimeline(page(), 'hover-only')
    expect(t.hover?.map((s) => s.id)).toEqual(['lensed'])
    expect([t.scroll, t.scrub, t.pins, t.loops, t.camera]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ])
    expect(t.auto.every((s) => s.duration === 0 && s.delay === 0)).toBe(true)
    // never drops it; system and always keep the whole timeline
    expect(policyTimeline(page(), 'never').hover).toBeUndefined()
    expect(policyTimeline(page(), 'system').loops).toHaveLength(1)
  })

  it('never shows every entrance at its end at once; system reduced fades it', () => {
    const [off] = reduceTimeline(page(), policyLevel('never', false)).auto
    expect([off!.duration, off!.delay]).toEqual([0, 0])
    const [reduced] = reduceTimeline(page(), policyLevel('system', true)).auto
    expect(reduced!.duration).toBe(200)
  })
})

describe('the show under the motion policy (docs/spec/motion.md, 9.27)', () => {
  const media = globalThis.matchMedia
  afterEach(() => {
    globalThis.matchMedia = media
  })
  const system = (reduce: boolean) => {
    globalThis.matchMedia = ((q: string) => ({
      matches: reduce && q.includes('prefers-reduced-motion'),
    })) as unknown as typeof globalThis.matchMedia
  }

  it('the show plays by the motion policy', () => {
    for (const reduce of [false, true]) {
      system(reduce)
      expect(policyMotionLevel('never')).toBe('off')
      // the show has no hover: hover only is never there
      expect(policyMotionLevel('hover-only')).toBe('off')
      expect(policyMotionLevel('always')).toBe('full')
      expect(policyMotionLevel('system')).toBe(reduce ? 'reduced' : 'full')
      expect(policyMotionLevel(undefined)).toBe(reduce ? 'reduced' : 'full')
    }
  })
})

describe('the Motion setting (docs/spec/shell.md, Settings › Motion)', () => {
  it("the app's Motion setting overrides the system's and is read on each play", () => {
    const store = new Map<string, string>()
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
    } as Storage
    const reduce = { matches: true }
    vi.stubGlobal('localStorage', storage)
    vi.stubGlobal('matchMedia', () => reduce)
    try {
      // nothing chosen: the system's prefers-reduced-motion
      expect(motionLevel()).toBe('reduced')
      reduce.matches = false
      expect(motionLevel()).toBe('full')
      // a choice wins, at once
      store.set('gladoffice.ui.motion', 'off')
      expect(motionLevel()).toBe('off')
      store.set('gladoffice.ui.motion', 'reduced')
      expect(motionLevel()).toBe('reduced')
      store.set('gladoffice.ui.motion', 'full')
      reduce.matches = true
      expect(motionLevel()).toBe('full')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
