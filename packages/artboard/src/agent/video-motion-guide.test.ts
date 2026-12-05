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
  VIDEO_RECIPES_GUIDE,
  VIDEO_RECIPES_SOURCE,
  VIDEO_MOTION_NEUTRAL,
  VIDEO_MOTION_NEUTRAL_SOURCE,
  VIDEO_MOTION_SOURCE,
} from './video-motion-guide'

const asset = (id: string) =>
  readFileSync(new URL(`../../../../apps/svg/samples/files/${id}.svg`, import.meta.url), 'utf8')

/** both topics: the core guide and its recipes */
const GUIDE = `${VIDEO_MOTION_GUIDE}\n${VIDEO_RECIPES_GUIDE}`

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
      expect(names()).toContain('video-recipes')
      expect(readGuide(artboardGuideTopics(), { topic: 'video-recipes' }).output).toBe(
        VIDEO_RECIPES_GUIDE,
      )
    } finally {
      dropVideoOps()
    }
    expect(names()).not.toContain('video-motion')
    expect(names()).not.toContain('video-recipes')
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
      expect(GUIDE).toContain(part)
    // about 60-90 lines of guidance, plus the two pointer pictures
    // each topic has its own cap (the final pass split the recipes out of the core guide):
    // the core at most 90 lines, the recipes with the light field section at most 120
    const lines = (text: string) => text.split('\n').filter((l) => l.trim()).length
    expect(lines(VIDEO_MOTION_GUIDE)).toBeGreaterThanOrEqual(50)
    expect(lines(VIDEO_MOTION_GUIDE)).toBeLessThanOrEqual(90)
    expect(lines(VIDEO_RECIPES_GUIDE)).toBeGreaterThanOrEqual(20)
    expect(lines(VIDEO_RECIPES_GUIDE)).toBeLessThanOrEqual(120)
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
      'effects respect the music',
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
      expect(GUIDE, part).toContain(part)
    // the shot table names the observe column among its columns
    expect(GUIDE).toMatch(/One row per shot:[^\n]*what to observe/)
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
      expect(GUIDE, part).toContain(part)
    // the evidence goes with the passed/failed/not_run report
    expect(GUIDE).toMatch(/must-have[^\n]*time[^\n]*FAIL/)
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
      expect(GUIDE, part).toContain(part)
    // one pointer: the light field's own section (feat/scene3d-light-field) is appended after the source
    expect(VIDEO_MOTION_SOURCE.split('addLightField')).toHaveLength(2)
    // the old advice the evidence calls generated is gone
    expect(GUIDE).not.toContain('Each click gets a ripple')
    expect(GUIDE).not.toContain('keeps a held subject or end card alive')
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
      'zoom^-0.57',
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
      expect(GUIDE, part).toContain(part)
    expect(GUIDE).not.toContain('**Pivot**')
    expect(GUIDE).not.toContain('a reveal into each target')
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
      expect(GUIDE, part).toContain(part)
    expect(GUIDE).not.toContain('a sound clip has no pitch of its own')
    expect(GUIDE).not.toContain('no synthesiser')
  })

  it("holds the final pass: a core, a recipes topic and the outside AIs' block", () => {
    // owner-approved 2026-11-21 (tmp/final36/FREEZE-STEPS.md 17-17d)
    // the core names the recipes in one line and says when to read them
    expect(VIDEO_MOTION_GUIDE).toMatch(
      /Recipes with numbers are in guide video-recipes; read the one you build/,
    )
    for (const recipe of [
      '### 10. Cuts with a cause',
      '### 11. Recipe: a software demo',
      '### 12.',
      '### 13. Recipes: sound',
    ])
      expect(VIDEO_RECIPES_GUIDE, recipe).toContain(recipe)
    expect(VIDEO_MOTION_GUIDE).not.toContain('A score of its own, in seven steps')
    // how to make it: the tool-neutral twin only
    for (const part of [
      'How to make it',
      'a video editor or a motion tool',
      'CSS or JS animation',
      'pure function of time',
      'encoded to video',
      'If you cannot make video',
    ])
      expect(VIDEO_MOTION_NEUTRAL, part).toContain(part)
    expect(GUIDE).not.toContain('How to make it')
    for (const part of [
      // 17b: one film-wide bloom, never blur on shapes, lifted by a flash
      'setFilm bloom {threshold 0.6, gain 0.15-0.25}',
      'never blur on shapes',
      '{at: hit+33, value: 0.28, ease: "ease-out"}',
      // 17c: the light field only for light, energy or speed
      'only when the subject really is about light, energy or speed; never add it to show off',
      'a light-field opener stuck onto an unrelated subject',
      // 17d: effects respect the music
      'in its gaps or on its beats, in a compatible pitch and register, thinned or ducked',
      'never left out on purpose',
      // the video ops of the final batch
      'cursorPath {id, stops',
      'fillColor, strokeColor, stopColors',
      'params.link',
      'text-stream',
      'chart-focus',
    ])
      expect(GUIDE, part).toContain(part)
  })

  it('holds the craft round', () => {
    // 2026-11-22 (tmp/opuscar-research/REPORT-zh.md 3.2 items 2-5 and 7), in our own words
    const NEUTRAL = VIDEO_MOTION_NEUTRAL
    for (const text of [GUIDE, NEUTRAL])
      for (const part of [
        // treatment: pick one of three, the first idea is the obvious one; differ from the example
        'before the six lines',
        'the first idea is usually the obvious one',
        'at least four of these six: structure, opening, signature shot, camera path, music shape, ending',
        // sound table in the treatment, every row heard
        'a sound table',
        'every row of it must be heard in the final mix',
        // hook, reconciled with the reading time
        'the first 3 s already hold an event',
        'a logo that builds up slowly never opens the film',
        'still gets its reading time',
        // sound: three layers, two real near-silences, the sound after one
        'three layers: an ambience bed, the main foley',
        'at least two real near-silences',
        'the first sound after one',
        // review: a strip every 0.2 s across each key action
        'a landing, a catch, a bounce',
        'a strip of frames every 0.2 s',
        // acting: anticipation and follow-through
        '**Anticipation**',
        '80-150 ms',
        'follow-through',
      ])
        expect(text, part).toContain(part)
    expect(GUIDE).toContain('render --around <ms> --step 200')
    // most actions stay silent: no rule that every action has a sound
    expect(`${GUIDE}\n${NEUTRAL}`).not.toMatch(/every (?:visible )?action has a sound/i)
  })

  it('holds the information films and the acting defaults', () => {
    // alpha borrow round (2026-12-02): five information-film recipes, and anticipation,
    // overshoot and follow-through in frames, in both twins
    for (const text of [GUIDE, VIDEO_MOTION_NEUTRAL])
      for (const part of [
        '### 14. Recipes: information films',
        '**Data story**',
        '**Spreadsheet film**',
        '**Briefing board** (choosing between options)',
        '**Product screencast**',
        '**Silent news short**',
        'it works with the sound off',
        'over 6-12 frames at 30 fps',
        'overshoots its rest value by about 5 %',
        'stop 3-6 frames after the body',
      ])
        expect(text, part).toContain(part)
    expect(VIDEO_MOTION_GUIDE).toContain('information films (a data story')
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
        'cursorPath',
        'addLightField',
        'addTable',
        'addChart',
      ]) {
        expect(GUIDE).toContain(op)
        expect(ops.has(op), op).toBe(true)
      }
    } finally {
      dropVideoOps()
    }
  })

  it('has a light field section whose three recipes apply as given', () => {
    expect(VIDEO_RECIPES_GUIDE.endsWith(LIGHT_FIELDS_SECTION)).toBe(true)
    expect(VIDEO_MOTION_GUIDE).not.toContain('### Light fields')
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
      expect(GUIDE).toContain(src)
      expect(GUIDE).toContain(id)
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
    // the twin is one text: its "How to make it" block (outside AIs only: GladOffice, code or
    // a plan; owner-approved 2026-11-21), then the core sections and the recipes in one
    // the count of GladOffice's built-in sounds is the op guide's alone (the twin names no tool)
    const opText = `${VIDEO_MOTION_SOURCE}\n${VIDEO_RECIPES_SOURCE}`.replace(
      'the 101 built-in sounds',
      'the built-in sounds',
    )
    const how = VIDEO_MOTION_NEUTRAL_SOURCE.indexOf('Motion for a video:')
    expect(VIDEO_MOTION_NEUTRAL_SOURCE.startsWith('How to make it')).toBe(true)
    const neutralText = VIDEO_MOTION_NEUTRAL_SOURCE.slice(how)
    const ops = sections(opText)
    const neutral = sections(neutralText)
    expect(neutral.map((s) => s.number)).toEqual(ops.map((s) => s.number))
    expect(ops).toHaveLength(15)
    neutral.forEach((s, i) => {
      expect(s.numbers, `section ${s.number}`).toEqual(ops[i]!.numbers)
      expect(s.lines, `section ${s.number}`).toBe(ops[i]!.lines)
    })
    expect(neutralText.split('\n')).toHaveLength(opText.split('\n').length)
    // GladOffice's ops, fields, easing names, effects, assets and checks stay in the op guide
    const names =
      /\b(?:setTransition|addAnimation|groupElements|setFilm|clipShape|setMediaClip|splitElement|updateElement|setCaptions|addCaption|resizeDocument|setElementTime|params\.\w+|video\.beats|design (?:check|read)|guide (?:video|animation)|spring-gentle|text-(?:rise|blur|pop)|word-swap|svg-cursor-\w+|reveal:|leave:|glide:)/
    expect(VIDEO_MOTION_SOURCE).toMatch(names)
    expect(VIDEO_RECIPES_SOURCE).toMatch(names)
    expect(VIDEO_MOTION_NEUTRAL_SOURCE).not.toMatch(names)
    expect(VIDEO_MOTION_NEUTRAL).toContain(ARROW_POINTER_SRC)
    expect(VIDEO_MOTION_NEUTRAL).toContain(HAND_POINTER_SRC)
  })

  it('names no GladOffice tool, CLI, MCP or check in the tool-neutral twin', () => {
    // owner rule, 2026-12-02: an exported prompt or guide assumes GladOffice is not installed
    const ours =
      /GladOffice|gladoffice|\bMCP\b|\bCLI\b|design[_ ](?:check|read|apply)|\bnpx\b|\bmcp install\b|\bguide design\b|ffmpeg/i
    expect(VIDEO_MOTION_NEUTRAL_SOURCE).not.toMatch(ours)
  })
})
