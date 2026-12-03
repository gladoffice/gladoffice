// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isRegistered, resolveEffect } from './choreograph'
import EFFECT_DATA from './data/motion-effects.json' with { type: 'json' }
import FAMILIES from './data/families.json' with { type: 'json' }
import {
  FAMILY_GROUPS,
  FAMILY_IDS,
  familyOf,
  familySlots,
  specId,
  styleFamily,
  type EffectSpec,
} from './families'

const root = join(import.meta.dirname, '..', '..', '..')
const read = (path: string) => JSON.parse(readFileSync(join(root, path), 'utf8'))
const stylepick: { id: string; category: string }[] = read('stylepick/data/styles.json')
const templateStyles: { id: string }[] = read('templates/styles/styles.json')
const categories = new Map(stylepick.map((s) => [s.id, s.category]))
const categoryOf = (id: string) => categories.get(id)
const ROWS = (EFFECT_DATA as { effects: Record<string, { kind: string; fallback: unknown }> })
  .effects
const families = (FAMILIES as unknown as { families: Record<string, Record<string, unknown>> })
  .families

/** every effect a family's slots name, its members' variants included */
function specsOf(slots: Record<string, unknown>): { spec: EffectSpec; transition: boolean }[] {
  const out: { spec: EffectSpec; transition: boolean }[] = []
  for (const k of ['S', 'title', 'cutoutS', 'svgS', 'appS', 'card', 'accent', 'L'])
    if (slots[k]) out.push({ spec: slots[k] as EffectSpec, transition: false })
  for (const k of ['T', 'P'])
    for (const s of (slots[k] as EffectSpec[] | undefined) ?? [])
      out.push({ spec: s, transition: false })
  for (const k of ['X', 'X2'])
    if (slots[k] && specId(slots[k] as EffectSpec) !== 'cut')
      out.push({ spec: slots[k] as EffectSpec, transition: true })
  return out
}

describe('motion families', () => {
  it('there are 64 motion families in the eleven groups of section 3', () => {
    expect(FAMILY_IDS).toHaveLength(64)
    expect(Object.values(FAMILY_GROUPS).flat().sort()).toEqual([...FAMILY_IDS].sort())
    expect(Object.keys(FAMILY_GROUPS)).toHaveLength(11)
  })

  it('every style resolves to one motion family', () => {
    const ids = new Set([...stylepick.map((s) => s.id), ...templateStyles.map((s) => s.id)])
    expect(ids.size).toBeGreaterThan(1000)
    for (const id of ids) {
      const family = styleFamily(id, categoryOf)
      expect(family, id).toBeDefined()
      expect(FAMILY_IDS, id).toContain(family)
    }
    // every family member is a real style, and listed in one family only
    const seen = new Map<string, string>()
    for (const [family, data] of Object.entries(families))
      for (const member of Object.keys(data.members as object)) {
        expect(categories.has(member), `${family}: ${member}`).toBe(true)
        expect(seen.get(member), member).toBeUndefined()
        seen.set(member, family)
      }
  })

  it('every effect a family names is in the catalogue, and plays now or falls back to one that does', () => {
    for (const [family, data] of Object.entries(families)) {
      const variants = [
        data,
        ...Object.values(data.members as Record<string, Record<string, unknown>>),
        ...(data.warm ? [data.warm as Record<string, unknown>] : []),
        ...(data.luxury ? [data.luxury as Record<string, unknown>] : []),
      ]
      for (const v of variants)
        for (const { spec, transition } of specsOf(v)) {
          const id = specId(spec)
          expect(ROWS[transition ? `t:${id}` : id], `${family}: ${id}`).toBeDefined()
          const kind = transition
            ? 'transition'
            : ROWS[id]!.kind === 'camera'
              ? 'camera'
              : 'element'
          const r = resolveEffect(spec, kind, isRegistered)
          // loops, hovers and overlays may play nothing yet; entrances and transitions always play
          if (transition || ROWS[id]!.kind === 'entrance')
            expect(r, `${family}: ${id}`).not.toBeNull()
          if (r) expect(isRegistered(r.effect, kind), `${family}: ${id} → ${r.effect}`).toBe(true)
        }
      for (const id of data.never as string[])
        expect(ROWS[id], `${family} never ${id}`).toBeDefined()
    }
  })

  it('auto-animate picks the family of the first non-profession style', () => {
    expect(familyOf({ styles: ['woodcut'] }, categoryOf)).toMatchObject({
      family: 'relief-print',
      reason: 'member',
    })
    expect(familyOf({ styles: ['prof-nonprofit', 'gouache-flat'] }, categoryOf).family).toBe(
      'gouache',
    )
    // by its taxonomy category when no family lists it
    expect(familyOf({ styles: ['kente'] }, categoryOf)).toMatchObject({
      family: 'weave-knit',
      reason: 'taxonomy',
    })
    // a second style in another family lends its signature
    expect(familyOf({ styles: ['collage', 'woodcut'] }, categoryOf)).toMatchObject({
      family: 'collage-scrapbook',
      secondary: 'relief-print',
    })
    // only profession styles: the professional family, by tier
    expect(familyOf({ styles: ['prof-bank'] }, categoryOf)).toMatchObject({
      family: 'professional',
      tier: 'calm',
    })
    expect(familyOf({ styles: ['prof-cafe'] }, categoryOf).tier).toBe('warm')
    expect(familyOf({ styles: ['prof-jewelry'] }, categoryOf).tier).toBe('luxury')
    expect(
      familySlots({ family: 'professional', reason: 'profession', tier: 'luxury' }),
    ).toMatchObject({ title: 'track-in', accent: 'sheen' })
  })

  it('the humour families come from their own styles or tags; looks pick print and textile families', () => {
    expect(familyOf({ styles: ['web1'] }, categoryOf).family).toBe('kitsch-web')
    expect(familyOf({ styles: ['y2k'] }, categoryOf).family).toBe('digital-neon')
    expect(familyOf({ styles: ['y2k'], tags: ['parody'] }, categoryOf).family).toBe('kitsch-web')
    expect(familyOf({ styles: ['flat-vector'], tags: ['Tier list'] }, categoryOf).family).toBe(
      'meme',
    )
    expect(familyOf({ styles: ['wabi-sabi'], looks: ['printmaking'] }, categoryOf).family).toBe(
      'relief-print',
    )
    expect(
      familyOf({ styles: ['wabi-sabi', 'risograph'], looks: ['printmaking'] }, categoryOf).family,
    ).toBe('screen-print')
    expect(
      familyOf({ styles: ['scandi'], looks: ['textile'], tags: ['knitwear'] }, categoryOf).family,
    ).toBe('weave-knit')
    expect(familyOf({ styles: ['scandi'], looks: ['textile'] }, categoryOf).family).toBe(
      'stitch-textile',
    )
    // a rug is woven; rugby, a drug or a shrug are not
    const textile = (tag: string) =>
      familyOf({ styles: ['scandi'], looks: ['textile'], tags: [tag] }, categoryOf).family
    for (const tag of ['rug', 'rugs', 'kilim rug', 'handwoven'])
      expect(textile(tag), tag).toBe('weave-knit')
    for (const tag of ['rugby', 'drug store', 'shrug'])
      expect(textile(tag), tag).toBe('stitch-textile')
  })

  it("a member's variant overrides its family's slots", () => {
    expect(familySlots(familyOf({ styles: ['ukiyo-e'] }, categoryOf)).S).toBe('key-block')
    expect(familySlots(familyOf({ styles: ['woodcut'] }, categoryOf)).S).toMatchObject({
      effect: 'ink-roll',
    })
    expect(familySlots(familyOf({ styles: ['photo-lowkey'] }, categoryOf))).toMatchObject({
      S: 'spotlight',
      X: 'fade',
    })
  })

  it('kinetic-type pops its title letter by letter; soft-utility-ui enters with a gentle squash-pop', () => {
    const kinetic = familySlots(familyOf({ styles: ['kinetic-type'] }, categoryOf))
    expect(kinetic.title).toEqual({ effect: 'text-pop', split: 'grapheme' })
    const soft = familySlots(familyOf({ styles: ['soft-utility-ui'] }, categoryOf))
    const gentle = { effect: 'squash-pop', params: { k: 0.04 } }
    expect(soft).toMatchObject({ S: gentle, appS: gentle, card: gentle })
  })
})
