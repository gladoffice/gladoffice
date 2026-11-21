// SPDX-License-Identifier: Apache-2.0
// The motion guide for a video (docs/spec/video.md, 6, Motion guide).
/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { readGuide } from '@gladoffice/platform/op-catalog'
import { applyDesignOps, designOpCatalogBody } from './design-ops'
import { createDocument } from '../utils/factory'
import type { LightFieldElement } from '../types'
import { artboardGuideTopics } from './tools'
import { keyframesGuide } from './keyframes-guide'
import { dropVideoOps, registerVideoOps } from './video-ops'
import {
  ARROW_POINTER_PATH,
  ARROW_POINTER_SRC,
  HAND_POINTER_PATH,
  HAND_POINTER_SRC,
  LIGHT_FIELD_RECIPES,
  LIGHT_FIELDS_SECTION,
  VIDEO_MOTION_GUIDE,
  VIDEO_MOTION_NEUTRAL,
  VIDEO_MOTION_NEUTRAL_SOURCE,
  VIDEO_MOTION_SOURCE,
} from './video-motion-guide'

const asset = (id: string) =>
  readFileSync(new URL(`../../../../apps/svg/samples/files/${id}.svg`, import.meta.url), 'utf8')

describe('the video motion guide', () => {
  it('is a guide topic of a video document only', () => {
    const names = () => artboardGuideTopics().map((t) => t.name)
    expect(names()).not.toContain('video-motion')
    registerVideoOps()
    try {
      expect(names()).toContain('video-motion')
      expect(readGuide(artboardGuideTopics(), { topic: 'video-motion' }).output).toBe(
        VIDEO_MOTION_GUIDE,
      )
    } finally {
      dropVideoOps()
    }
    expect(names()).not.toContain('video-motion')
  })

  it('covers treatment, shots, beats, easing, density, cuts, type, photos, footage and a demo', () => {
    for (const part of [
      'carrier',
      'signature shot',
      'Shot table',
      'video.beats',
      'reveal',
      'glide',
      'leave',
      'at most a third of the elements',
      'more than 1.5 s',
      'at least 2 s',
      'no fade or dissolve',
      '0.5 s plus 0.3 s per word',
      'Ken Burns) is texture',
      '1.15 times',
      'One grade and grain for the whole film: setFilm',
      'well-paced animated slides',
      'Lower third',
      'Picture in picture',
      'Device frame',
      'software demo',
      'ripple',
      'design check reports motion problems for videos',
      'Film a subject, not a page',
      'No slide stacks',
      'Something turns',
      'Cross, then land',
      'never freezes',
      'Card flip',
    ])
      expect(VIDEO_MOTION_GUIDE).toContain(part)
    // about 60-90 lines of guidance, plus the two pointer pictures
    const lines = VIDEO_MOTION_GUIDE.split('\n').filter((l) => l.trim()).length
    expect(lines).toBeGreaterThanOrEqual(50)
    expect(lines).toBeLessThanOrEqual(90)
  })

  it('holds the research round', () => {
    for (const part of [
      // a6: the brief, facts only, numbers checked after export
      'only the facts and numbers given',
      'check every number on screen against the source',
      // a1: the sixth treatment line
      'Write six lines',
      'what changes for the viewer',
      // a2: the observe column
      'observe',
      // a3: content right, motion still weak
      'Content right, motion still weak',
      'equal size and length',
      'only a thumbnail',
      'a slow push fills the rest',
      // a4: the order of work
      'riskiest shot first',
      'rough pass',
      'after its main action ends',
      // a5: sound
      'contact or settling',
      'one beat or event time',
      'most actions silent',
      'earlier accent',
      // a7: charts
      'shared zero baseline',
      'exact values',
      // a8: sound off
      'with the sound off',
      // a9: vertical
      '9:16',
      'resizeDocument',
      'never crop',
      // a10: the report
      'passed, failed or not_run',
    ])
      expect(VIDEO_MOTION_GUIDE, part).toContain(part)
    // the shot table names the observe column among its columns
    expect(VIDEO_MOTION_GUIDE).toMatch(/One row per shot:[^\n]*what to observe/)
  })

  it('holds round 2', () => {
    for (const part of [
      // pixel evidence: a must-have list, each seen at a time or FAIL; a cold read first
      'must-have',
      'FAIL',
      'cold',
      'then compare it with the brief',
      // sound design
      'paper, wood, metal, glass, water',
      'near-silence before',
      'pre-lap',
      'palette follows the style',
      'machine gun',
      // one-sentence requests
      'one sentence',
      'social 10-20 s, promo 15-45 s, explainer 45-120 s',
      'Douyin, Xiaohongshu, TikTok, Reels or Shorts',
      'sound on unless',
      'Never describe media you have not looked at',
    ])
      expect(VIDEO_MOTION_GUIDE, part).toContain(part)
    // the evidence goes with the passed/failed/not_run report
    expect(VIDEO_MOTION_GUIDE).toMatch(/must-have[^\n]*time[^\n]*FAIL/)
  })

  it('holds the hero round', () => {
    // owner-approved 2026-11-21 (tmp/openmotion-compare, tmp/hero-experiment): aim for stunning
    for (const part of [
      // the story step: three different story lines, one bold; forms and techniques
      'three story lines',
      'one of them bold',
      '| Form | Suits | Shots |',
      'Techniques, for any form',
      'becomes numbers',
      // the hero form and its exemption, declared in the notes
      'Hero form',
      'the line hero',
      // one anchor table for picture and sound
      'anchors',
      'One anchor table drives the picture and the sound',
      // the frame-check loop, transitions at rest in rendered frames, the final output
      'Frame-check loop, after every change',
      '3-5',
      'page transitions at rest',
      'frames of the exported MP4 itself',
      // the impact recipe
      '80 ms of near-silence',
      'for 2 frames',
      'vignette and grain at 0',
      'then stays still',
      // springs, the user's words, generated tells (no ripple, no idle noise by default)
      'damping',
      'When the user says',
      '0.7×',
      'Looks generated',
      'No ripple by default',
      'only on a living thing',
      // caused transitions with numbers
      'through a button',
      'object becomes the world',
      'dip to dark',
      'iris from the click',
      'Worlds never cross-fade',
      // video facts, data and captions
      'H.264',
      '15-25 %',
      'one series in the accent',
      '1.2-1.6 s',
      'Group the words by tone',
      'never a full-width bar',
      // the light field, one cross-reference only
      'addLightField',
    ])
      expect(VIDEO_MOTION_GUIDE, part).toContain(part)
    // one pointer: the light field's own section (feat/scene3d-light-field) is appended after the source
    expect(VIDEO_MOTION_SOURCE.split('addLightField')).toHaveLength(2)
    // the old advice the evidence calls generated is gone
    expect(VIDEO_MOTION_GUIDE).not.toContain('Each click gets a ripple')
    expect(VIDEO_MOTION_GUIDE).not.toContain('keeps a held subject or end card alive')
  })

  it('holds the v2 round', () => {
    // owner-approved 2026-11-21 (tmp/openmotion-compare/DISSECTION.md, A: films 03, 06, 07, 08)
    for (const part of [
      // the match-cut relay: one circle, the cut kit, one spin across cuts
      'match the circle',
      'same centre and radius',
      '2-frame dissolve of the subject only',
      '4-frame flash from 0.22 to 0.02',
      '6-frame thin echo ring',
      'cubic-bezier(1/3, ω0·D/(3Δθ), 2/3, 1 − ω1·D/(3Δθ))',
      // the hand-feel cursor
      'bent 15-20 % of the distance',
      '5-7 px past the target',
      'within 0.35 s',
      '0.85 in 90 ms',
      'zoom^-0.4',
      // the card flip in the Pivot slot; the hinge maths live in guide keyframes
      'cubic-bezier(1/3, 0.04, 2/3, 0.96)',
      '1.5, 1.0, 1.0, 0.75 s',
      'wind-up of 23°',
      'spring(0.65,7)',
      'edge glint',
      // the chart hover tour
      'A hover tour: 3-5 stops of 0.5-1.0 s',
      'drop to 30 %',
      'to 17 %',
      'one shared highlight bar',
      'about 0.1 s late',
      'tabular figures',
      'at least 1.5 s',
      // impact over a light ground
      'only 0.16-0.30',
    ])
      expect(VIDEO_MOTION_GUIDE, part).toContain(part)
    expect(VIDEO_MOTION_GUIDE).not.toContain('**Pivot**')
    expect(VIDEO_MOTION_GUIDE).not.toContain('a reveal into each target')
    expect(keyframesGuide()).toContain('x = px - (px cos a - py sin a)')
  })

  it('holds the sound round', () => {
    // owner-approved 2026-11-21 (tmp/openmotion-compare/prompt-runs/_gladoffice-audio-poc/stage2-07)
    for (const part of [
      // library music and built-ins only when they fit; else a score of its own
      'only where it fits really well',
      'compose the score yourself on the anchor table',
      '101 built-in sounds',
      // the seven steps, with the sound tools (2026-11-21)
      'music_conform with the anchor table',
      '5/8 (2+3) or 6/8 (3+3)',
      'ritardando bar',
      'short rest bar whose section cuts the tails (cutTails)',
      'never a pad',
      'music_render, which stops at the score',
      'an insertSynth per event at its anchor',
      'align peak',
      'insertSynth overlays, so nothing moves',
      'a gate over the rest bar',
      'truePeakCeilingDb −1.5',
      'addAudioClip file',
      // impact sound and sound that follows the motion
      '80 ms of near-silence',
      'from 90-100 to 40-48 Hz over 0.3 s',
      'a tick per 30° of turn',
      'pentatonic',
    ])
      expect(VIDEO_MOTION_GUIDE, part).toContain(part)
    expect(VIDEO_MOTION_GUIDE).not.toContain('a sound clip has no pitch of its own')
    expect(VIDEO_MOTION_GUIDE).not.toContain('no synthesiser')
  })

  it('names only ops the video catalog has', () => {
    registerVideoOps()
    try {
      const ops = new Set(designOpCatalogBody().ops.map((e) => e.op))
      for (const op of [
        'addAnimation',
        'setTransition',
        'groupElements',
        'setElementTime',
        'setMediaClip',
        'splitElement',
        'setCaptions',
        'addCaption',
        'resizeDocument',
      ]) {
        expect(VIDEO_MOTION_GUIDE).toContain(op)
        expect(ops.has(op), op).toBe(true)
      }
    } finally {
      dropVideoOps()
    }
  })

  it('has a light field section whose three recipes apply as given', () => {
    expect(VIDEO_MOTION_GUIDE.endsWith(LIGHT_FIELDS_SECTION)).toBe(true)
    expect(VIDEO_MOTION_NEUTRAL).not.toContain('Light fields')
    for (const part of [
      '### Light fields',
      'Never behind text that must be read',
      'one per scene',
      '30 000',
      "on the element's clock",
      'Silk ribbon',
      'Vortex and tunnel',
      'white flash',
    ])
      expect(LIGHT_FIELDS_SECTION, part).toContain(part)
    registerVideoOps()
    try {
      for (const [name, ops] of Object.entries(LIGHT_FIELD_RECIPES)) {
        // printed as compact JSON, one op after another
        for (const op of ops) expect(LIGHT_FIELDS_SECTION).toContain(JSON.stringify(op))
        const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
        const r = applyDesignOps(doc, [...ops])
        if ('failure' in r) throw new Error(`${name}: ${r.failure.error}`)
        const el = r.doc.pages[0]!.elements[0] as LightFieldElement
        // every key kept: no path or easing the field drops
        const keyed = ops.flatMap((op) =>
          op.op === 'keyLightField'
            ? [op.path]
            : Object.keys((op.field as { keys?: object }).keys ?? {}),
        )
        expect(Object.keys(el.field.keys ?? {}).sort(), name).toEqual([...new Set(keyed)].sort())
        // and every easing an easing id the field keeps
        const eases = (o: unknown) => JSON.stringify(o).split('"ease"').length - 1
        expect(eases(el.field.keys), name).toBe(eases(ops))
        // strands × points at most about 30 000
        const points = el.field.layers
          .filter((l) => l.kind === 'strands')
          .reduce((n, l) => n + (l.count ?? 120) * (l.points ?? 220), 0)
        expect(points, name).toBeLessThanOrEqual(30_000)
      }
    } finally {
      dropVideoOps()
    }
  })

  it("the pointer pictures are the SVG assets' drawings", () => {
    for (const [id, path, src] of [
      ['svg-cursor-arrow', ARROW_POINTER_PATH, ARROW_POINTER_SRC],
      ['svg-cursor-hand', HAND_POINTER_PATH, HAND_POINTER_SRC],
    ] as const) {
      expect(asset(id)).toContain(`d="${path}"`)
      expect(src).toMatch(/^data:image\/svg\+xml;base64,/)
      expect(Buffer.from(src.split(',')[1]!, 'base64').toString()).toContain(`d="${path}"`)
      expect(VIDEO_MOTION_GUIDE).toContain(src)
      expect(VIDEO_MOTION_GUIDE).toContain(id)
    }
  })

  it('has a tool-neutral twin with the same sections, rules and numbers and no op names', () => {
    // owner decision, 2026-11-18: outside AIs get the guide without GladOffice's ops
    const sections = (text: string) =>
      text.split(/^### /m).map((part) => {
        const heading = part.split('\n')[0]!
        const numbers = new Set(part.replace(/\{\w+\}/g, '').match(/\d+(?:\.\d+)?/g) ?? [])
        const lines = part.split('\n').filter((l) => /^(?:- |\d+\. )/.test(l)).length
        return { number: heading.match(/^\d+\./)?.[0] ?? '', numbers: [...numbers].sort(), lines }
      })
    const ops = sections(VIDEO_MOTION_SOURCE)
    const neutral = sections(VIDEO_MOTION_NEUTRAL_SOURCE)
    expect(neutral.map((s) => s.number)).toEqual(ops.map((s) => s.number))
    expect(ops).toHaveLength(12)
    neutral.forEach((s, i) => {
      expect(s.numbers, `section ${s.number}`).toEqual(ops[i]!.numbers)
      expect(s.lines, `section ${s.number}`).toBe(ops[i]!.lines)
    })
    expect(VIDEO_MOTION_NEUTRAL_SOURCE.split('\n')).toHaveLength(
      VIDEO_MOTION_SOURCE.split('\n').length,
    )
    // GladOffice's ops, fields, easing names, effects, assets and checks stay in the op guide
    const names =
      /\b(?:setTransition|addAnimation|groupElements|setFilm|clipShape|setMediaClip|splitElement|updateElement|setCaptions|addCaption|resizeDocument|setElementTime|params\.\w+|video\.beats|design (?:check|read)|guide (?:video|animation)|spring-gentle|text-(?:rise|blur|pop)|word-swap|svg-cursor-\w+|reveal:|leave:|glide:)/
    expect(VIDEO_MOTION_SOURCE).toMatch(names)
    expect(VIDEO_MOTION_NEUTRAL_SOURCE).not.toMatch(names)
    expect(VIDEO_MOTION_NEUTRAL).toContain(ARROW_POINTER_SRC)
    expect(VIDEO_MOTION_NEUTRAL).toContain(HAND_POINTER_SRC)
  })
})
