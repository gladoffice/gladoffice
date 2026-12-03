// SPDX-License-Identifier: Apache-2.0
/**
 * Motion families (docs/spec/motion.md, 3): which family a template's styles, looks and
 * tags give, and the family's slots with its member's variant on top. Data in
 * `data/families.json`; the stylepick taxonomy category comes from the caller (the style
 * catalogue is not part of the artboard package).
 */
import FAMILIES from './data/families.json' with { type: 'json' }

/** an effect choice: an id, or an id with parameters, duration and easing */
export type EffectSpec =
  | string
  | {
      effect: string
      params?: Record<string, unknown>
      ms?: number
      easing?: string
      /** a text effect's segments (ElementAnimation.split) */
      split?: 'line' | 'word' | 'grapheme'
    }

export interface FamilySlots {
  /** the signature entrance for the page's hero */
  S: EffectSpec
  /** a title signature: the title takes it and the hero picture takes P */
  title?: EffectSpec
  /** an app's onboarding signature, when the family's own is too large for a screen (4.17) */
  appS?: EffectSpec
  /** the signature for a cut-out hero, and for an inlined SVG hero */
  cutoutS?: EffectSpec
  svgS?: EffectSpec
  T: EffectSpec[]
  P: EffectSpec[]
  card?: EffectSpec
  /** the deck's one accent (a stamp, a sheen, tape) */
  accent?: EffectSpec
  X: EffectSpec
  X2?: EffectSpec
  L?: EffectSpec
  camera?: string
  /** entrances' easing modifier (stop-motion families play on twos) */
  easing?: string
  /** stats count with this instead of count-up */
  count?: string
  /** ms between units, when the family keeps a strict rhythm */
  stagger?: number
  /** the family lists parallax among its fits (7.6) */
  parallax?: boolean
  /** the looks may replace a generic signature (7.3: still life, dark ground …) */
  lookSwap?: boolean
  /** reels cut without a transition every third page (4.18) */
  cuts?: boolean
  /** an exported website keeps page transitions (9.5, decision 5) */
  'web-transition'?: boolean
  never: string[]
}

/** a voice's pools (docs/spec/motion.md, 7.11) */
export const VOICE_POOLS = [
  'hero',
  'picture',
  'title',
  'text',
  'label',
  'quote',
  'card',
  'mark',
  'rule',
  'figure',
  'transitions',
  'section',
  'ambient',
  // 7.12: a second effect once a document, a website's scroll and hover pieces
  'emphasis',
  'web',
] as const
export type VoicePool = (typeof VOICE_POOLS)[number]
/** auto-animate v3's pools of effects per element class (7.11) */
export type Voice = Partial<Record<VoicePool, EffectSpec[]>>

interface FamilyData extends FamilySlots {
  voice?: Voice
  /** a member's slots, and pools of its own voice over the family's (7.11) */
  members: Record<string, Partial<FamilySlots> & { voice?: Voice }>
  warm?: Partial<FamilySlots>
  luxury?: Partial<FamilySlots>
  warmCategories?: string[]
  luxuryStyles?: string[]
}

const DATA = FAMILIES as unknown as {
  taxonomy: Record<string, string>
  groups: Record<string, string[]>
  humourTags: Record<string, string[]>
  families: Record<string, FamilyData>
  voices: Record<string, Voice>
}

export const FAMILY_IDS: readonly string[] = Object.keys(DATA.families)
export const FAMILY_GROUPS: Readonly<Record<string, readonly string[]>> = DATA.groups
const TAXONOMY_FAMILIES: Readonly<Record<string, string>> = DATA.taxonomy

/** each style listed as a family's member */
const MEMBER_OF = new Map<string, string>()
for (const [family, data] of Object.entries(DATA.families))
  for (const id of Object.keys(data.members)) MEMBER_OF.set(id, family)

/** a style id and its stylepick taxonomy category (`styles.json` `category`) */
export type StyleCategories = (styleId: string) => string | undefined

const isProfession = (id: string) => id.startsWith('prof-')

/**
 * A style's family (3.1, rule 2): its explicit membership, else its taxonomy category's
 * default; `undefined` for an unknown style without a category.
 */
export function styleFamily(id: string, categoryOf: StyleCategories): string | undefined {
  if (isProfession(id)) return 'professional'
  return MEMBER_OF.get(id) ?? TAXONOMY_FAMILIES[categoryOf(id) ?? '']
}

/** where a template's family came from (the dry-run report) */
export type FamilyReason = 'member' | 'taxonomy' | 'profession' | 'tag' | 'look' | 'none'

export interface FamilyChoice {
  family: string
  /** the style that chose it (first non-profession style), when one did */
  style?: string
  reason: FamilyReason
  /** a second style in another family that lends its signature (3.1, rule 4) */
  secondary?: string
  /** the professional family's tier */
  tier?: 'calm' | 'warm' | 'luxury'
}

const lower = (xs: readonly string[] | undefined) => (xs ?? []).map((x) => x.toLowerCase())

/**
 * A template's family (3.1): its first non-profession style's, with the humour families
 * chosen by their own styles or by tags (rule 5), and the `printmaking` and `textile`
 * looks' exceptions (rule 3); with only profession styles, the professional family.
 */
export function familyOf(
  t: { styles?: readonly string[]; looks?: readonly string[]; tags?: readonly string[] },
  categoryOf: StyleCategories,
): FamilyChoice {
  const styles = t.styles ?? []
  const tags = lower(t.tags)
  const looks = lower(t.looks)
  const own = styles.filter((s) => !isProfession(s))
  const first = own[0]
  const secondaryOf = (family: string) => {
    for (const s of own.slice(1)) {
      const f = styleFamily(s, categoryOf)
      if (f && f !== family) return f
    }
    return undefined
  }
  const choose = (family: string, reason: FamilyReason, style?: string): FamilyChoice => {
    const secondary = secondaryOf(family)
    return { family, reason, ...(style ? { style } : {}), ...(secondary ? { secondary } : {}) }
  }

  // rule 5: the humour families by their tags (their own styles resolve as members)
  for (const humour of ['meme', 'kitsch-web'])
    if (DATA.humourTags[humour]!.some((tag) => tags.includes(tag)))
      return choose(humour, 'tag', first)

  if (!first) {
    const prof = styles.find(isProfession)
    if (!prof) return { family: 'quiet-minimal', reason: 'none' }
    const data = DATA.families.professional!
    const category = categoryOf(prof) ?? ''
    const tier = styles.some((s) => data.luxuryStyles?.includes(s))
      ? 'luxury'
      : data.warmCategories?.includes(category)
        ? 'warm'
        : 'calm'
    return { family: 'professional', reason: 'profession', style: prof, tier }
  }

  const family = styleFamily(first, categoryOf) ?? 'quiet-minimal'
  const reason: FamilyReason = MEMBER_OF.has(first) ? 'member' : 'taxonomy'
  const print = ['relief-print', 'intaglio', 'screen-print', 'newsprint-xerox', 'ephemera']
  // rule 3: a mood style whose pictures are prints, or a textile look
  if (looks.includes('printmaking') && !print.includes(family)) {
    const printFamily = own
      .map((s) => styleFamily(s, categoryOf))
      .find((f) => f && print.includes(f))
    return choose(printFamily ?? 'relief-print', 'look', first)
  }
  if (looks.includes('textile') && family !== 'stitch-textile' && family !== 'weave-knit') {
    const woven = tags.some((tag) => /knit|weav|woven|carpet|\brugs?\b|kilim|basket|bead/.test(tag))
    return choose(woven ? 'weave-knit' : 'stitch-textile', 'look', first)
  }
  return choose(family, reason, first)
}

/** a family's slots, with the member style's variant (or the professional tier) on top */
export function familySlots(choice: FamilyChoice): FamilySlots {
  const data = DATA.families[choice.family] ?? DATA.families['quiet-minimal']!
  const { members, warm, luxury, warmCategories, luxuryStyles, voice, ...base } = data
  void voice
  void warmCategories
  void luxuryStyles
  let slots: FamilySlots = { ...base }
  if (choice.family === 'professional') {
    if (choice.tier === 'warm' || choice.tier === 'luxury') slots = { ...slots, ...warm }
    if (choice.tier === 'luxury') slots = { ...slots, ...luxury }
  }
  const variant = choice.style ? members[choice.style] : undefined
  if (variant) {
    const { voice: memberVoice, ...own } = variant
    void memberVoice
    slots = { ...slots, ...own }
  }
  return slots
}

/** the id of an effect choice */
export const specId = (spec: EffectSpec): string => (typeof spec === 'string' ? spec : spec.effect)

/** the group a family is in (section 3's eleven groups) */
const groupOf = (family: string): string | undefined =>
  Object.entries(FAMILY_GROUPS).find(([, list]) => list.includes(family))?.[0]

/**
 * A family's voice (7.11): the member style's own pools over the family's, over its group's
 * voice and the default voice; a pool a member or family names replaces the one below. `hero`
 * is the family's own only (empty: the choreographer takes the family's `S`, with the looks'
 * changes).
 */
export function familyVoice(choice: FamilyChoice): Required<Voice> {
  const family = DATA.families[choice.family] ? choice.family : 'quiet-minimal'
  const member = choice.style ? DATA.families[family]!.members[choice.style]?.voice : undefined
  const own = { ...DATA.families[family]!.voice, ...member }
  const group = DATA.voices[groupOf(family) ?? ''] ?? {}
  const base = DATA.voices.default ?? {}
  const out = {} as Required<Voice>
  for (const pool of VOICE_POOLS) out[pool] = own[pool] ?? group[pool] ?? base[pool] ?? []
  out.hero = own.hero ?? []
  return out
}
