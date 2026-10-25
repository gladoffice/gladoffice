// SPDX-License-Identifier: Apache-2.0
/**
 * Design module data checks (design SPEC section 15 "Data checks"): unique ids, existing
 * references, stimulus plan ↔ catalogue, fragment pairs. Fragment content checks
 * (headings, lengths) grow with the fragments in M2.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { iso31661 } from 'iso-3166'
import { readJson } from './data'
import { checkFragment, loadFragments } from './fragments'
import { checkKeywords } from './keywords'
import { checkTaxonomy, type Taxonomy, type TaxonomyStyle } from './taxonomy'
import { checkDefaults, checkItems } from './items'
import { ITEM_NAME_LANGS, VALUE_CHECKS } from './item-checks'
import { LANGS as LANGS_UI } from '@gladoffice/i18n'
import { AUTHORED_LANGS as LANGS, AUTHORED_PROMPT_LANGS } from '../../src/core/i18n'

/** Languages every category, era and use name must have: the interface languages; zh-TW is generated. */
const TAXONOMY_LANGS = LANGS_UI.filter((l) => l !== 'zh-TW')

export interface Issue {
  level: 'error' | 'warn'
  where: string
  message: string
}
/** `release`: a missing fragment translation is an error, not a warning. */
export interface ValidateOptions {
  release?: boolean
}

interface Style {
  id: string
  family: string
  name: { zh: string; en: string }
  tags?: string[]
  temperament: Record<string, number>
  temperamentStatus: string
  method: string
  regions: string[]
  breadth: string
  stimulus: boolean
  batch: number | null
  copyVoice?: boolean
}
interface PlanItem {
  id: string
  style: string
  theme: string
  batch: number
  method: string
  file: string
}
interface Named {
  id: string
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/
const HEX = /^#[0-9A-Fa-f]{6}$/
const TEMPERAMENT_STATUS = ['draft-from-tags', 'draft-scored', 'reviewed']
const METHODS = ['image', 'image+pixelate', 'code']
const PALETTE_ROLES = ['ground', 'panel', 'text', 'primary', 'secondary']

function duplicates(ids: string[]): string[] {
  const seen = new Set<string>()
  return [...new Set(ids.filter((id) => (seen.has(id) ? true : (seen.add(id), false))))]
}

export function validateDesign(root: string, opts: ValidateOptions = {}): Issue[] {
  const issues: Issue[] = []
  const err = (where: string, message: string) => issues.push({ level: 'error', where, message })
  const d = (f: string) => `data/${f}`
  const j = <T>(f: string) => readJson<T>(d(f), root)

  const axes = j<{ axes: Named[] }>('temperament.json').axes.map((a) => a.id)
  // Tag id (`<axis>-<pole>`, e.g. era-nostalgic) → [axis, sign]: a tag must name a pole the
  // style's temperament leans to.
  const poleOfTag = new Map<string, [string, number]>()
  for (const a of j<{ axes: { id: string; poles: { value: number; en: string }[] }[] }>(
    'temperament.json',
  ).axes)
    for (const p of a.poles) poleOfTag.set(`${a.id}-${p.en}`, [a.id, Math.sign(p.value)])
  const families = j<Named[]>('families.json').map((f) => f.id)
  const styles = j<Style[]>('styles.json')
  const styleById = new Map(styles.map((s) => [s.id, s]))
  const iso = new Set(iso31661.map((c) => c.alpha2))
  const checkAffinity = (where: string, affinity: Record<string, number> | null | undefined) => {
    for (const [k, v] of Object.entries(affinity ?? {})) {
      if (!axes.includes(k)) err(where, `affinity uses unknown axis ${k}`)
      if (typeof v !== 'number' || v < -2 || v > 2) err(where, `affinity ${k} must be within -2..2`)
    }
  }

  for (const id of duplicates(families)) err(d('families.json'), `duplicate id ${id}`)
  for (const id of duplicates(styles.map((s) => s.id))) err(d('styles.json'), `duplicate id ${id}`)
  for (const s of styles) {
    const w = `${d('styles.json')} ${s.id}`
    if (!SLUG.test(s.id)) err(w, 'id must be kebab-case')
    if (!families.includes(s.family)) err(w, `unknown family ${s.family}`)
    if (!s.name?.zh || !s.name?.en) err(w, 'name needs zh and en')
    const keys = Object.keys(s.temperament ?? {})
    if (keys.length !== axes.length || axes.some((a) => !keys.includes(a))) {
      err(w, `temperament must have exactly the axes ${axes.join(', ')}`)
    }
    for (const [k, v] of Object.entries(s.temperament ?? {})) {
      if (typeof v !== 'number' || v < -2 || v > 2) err(w, `temperament ${k} must be within -2..2`)
    }
    for (const tag of s.tags ?? []) {
      const pole = poleOfTag.get(tag)
      if (!pole) err(w, `unknown tag ${tag}`)
      else if ((s.temperament?.[pole[0]] ?? 0) * pole[1] < 1)
        err(w, `tag ${tag} disagrees with temperament ${pole[0]}=${s.temperament?.[pole[0]]}`)
    }
    if (!TEMPERAMENT_STATUS.includes(s.temperamentStatus))
      err(w, `unknown temperamentStatus ${s.temperamentStatus}`)
    if (!METHODS.includes(s.method)) err(w, `unknown method ${s.method}`)
    if (s.breadth !== 'general' && s.breadth !== 'niche') err(w, `unknown breadth ${s.breadth}`)
    for (const r of s.regions)
      if (!iso.has(r)) err(w, `region ${r} is not an ISO 3166-1 alpha-2 code`)
    if (s.stimulus && !(Number.isInteger(s.batch) && s.batch! >= 1))
      err(w, 'stimulus styles need a batch number')
    if (!s.stimulus && s.batch !== null) err(w, 'styles without stimulus images have batch null')
  }

  // Stimulus plan ↔ catalogue (IMAGES.md, design SPEC 3.2).
  const themes = j<{ themes: Named[] }>('themes.json').themes.map((t) => t.id)
  const plan = readJson<PlanItem[]>('stimuli/plan.json', root)
  for (const id of duplicates(plan.map((p) => p.id))) err('stimuli/plan.json', `duplicate id ${id}`)
  for (const p of plan) {
    const w = `stimuli/plan.json ${p.id}`
    const s = styleById.get(p.style)
    if (p.id !== `${p.style}--${p.theme}`) err(w, 'id must be <style>--<theme>')
    if (!themes.includes(p.theme)) err(w, `unknown theme ${p.theme}`)
    if (!s) err(w, `unknown style ${p.style}`)
    else {
      if (!s.stimulus) err(w, `style ${p.style} is not marked stimulus: true`)
      if (s.batch !== p.batch) err(w, `batch ${p.batch} differs from the style's batch ${s.batch}`)
      if (s.method !== p.method)
        err(w, `method ${p.method} differs from the style's method ${s.method}`)
    }
    if (p.file !== `public/design/stimuli/img/${p.id}.webp`)
      err(w, 'file must be public/design/stimuli/img/<id>.webp')
  }
  const planned = new Set(plan.map((p) => p.id))
  for (const s of styles.filter((x) => x.stimulus)) {
    for (const t of themes) {
      if (!planned.has(`${s.id}--${t}`)) err(`stimuli/plan.json`, `missing ${s.id}--${t}`)
    }
  }

  // Palettes.
  const pal = j<{
    categories: Named[]
    palettes: (Named & { category: string; colors: Record<string, string>; regions: string[] })[]
  }>('palettes.json')
  const categories = pal.categories.map((c) => c.id)
  for (const id of duplicates(pal.palettes.map((p) => p.id)))
    err(d('palettes.json'), `duplicate id ${id}`)
  for (const p of pal.palettes) {
    const w = `${d('palettes.json')} ${p.id}`
    if (!categories.includes(p.category)) err(w, `unknown category ${p.category}`)
    for (const role of PALETTE_ROLES)
      if (!HEX.test(p.colors?.[role] ?? '')) err(w, `colors.${role} must be #RRGGBB`)
    for (const r of p.regions ?? [])
      if (!iso.has(r)) err(w, `region ${r} is not an ISO 3166-1 alpha-2 code`)
  }

  // Voices, compat, bans, schemes, shapes.
  const voices = j<{ voices: Named[] }>('voices.json').voices.map((v) => v.id)
  const compat = j<{
    voices: string[]
    families: Record<string, Record<string, number>>
    overrides: Record<string, Record<string, number>>
  }>('compat.json')
  if (JSON.stringify(compat.voices) !== JSON.stringify(voices))
    err(d('compat.json'), 'voices must match voices.json in order')
  for (const [f, row] of Object.entries(compat.families)) {
    if (!families.includes(f)) err(d('compat.json'), `unknown family ${f}`)
    for (const v of Object.keys(row))
      if (!voices.includes(v)) err(d('compat.json'), `${f}: unknown voice ${v}`)
  }
  for (const f of families)
    if (!(f in compat.families)) err(d('compat.json'), `family ${f} has no row`)
  for (const [s, row] of Object.entries(compat.overrides)) {
    if (!styleById.has(s)) err(d('compat.json'), `override for unknown style ${s}`)
    for (const v of Object.keys(row))
      if (!voices.includes(v)) err(d('compat.json'), `${s}: unknown voice ${v}`)
  }

  const bans = j<{
    base: Named[]
    hard: Named[]
    conditional: Named[]
    winsBackExamples: Record<string, string[]>
  }>('bans.json')
  const winnable = new Set([...bans.base, ...bans.conditional].map((b) => b.id))
  const hard = new Set(bans.hard.map((b) => b.id))
  for (const id of duplicates([...bans.base, ...bans.hard, ...bans.conditional].map((b) => b.id))) {
    err(d('bans.json'), `duplicate id ${id}`)
  }
  for (const [s, ids] of Object.entries(bans.winsBackExamples)) {
    if (!styleById.has(s)) err(d('bans.json'), `winsBackExamples: unknown style ${s}`)
    for (const id of ids) {
      if (hard.has(id))
        err(d('bans.json'), `winsBackExamples.${s}: ${id} is a hard ban and cannot be won back`)
      else if (!winnable.has(id)) err(d('bans.json'), `winsBackExamples.${s}: unknown ban ${id}`)
    }
  }

  const color = j<
    { schemes: (Named & { affinity?: Record<string, number> })[] } & Record<
      'tones' | 'hues' | 'neutrals' | 'substrates' | 'inks' | 'inkPairs' | 'inkTrios' | 'finishes',
      Named[]
    >
  >('color.json')
  for (const s of color.schemes) checkAffinity(`${d('color.json')} scheme ${s.id}`, s.affinity)
  for (const s of j<(Named & { affinity?: Record<string, number> })[]>('shapes.json')) {
    checkAffinity(`${d('shapes.json')} ${s.id}`, s.affinity)
  }

  // Coverage lists point at real styles.
  for (const list of ['art-movements', 'literary-movements', 'professions']) {
    for (const item of j<{ id: string | null; en: string }[]>(`coverage/${list}.json`)) {
      if (item.id !== null && !styleById.has(item.id)) {
        err(d(`coverage/${list}.json`), `${item.en}: unknown style ${item.id}`)
      }
    }
  }

  // Display names (names.json): every item of each list, in every language (B24).
  const names = j<{ names: Record<string, Record<string, Record<string, string>>> }>(
    'names.json',
  ).names
  const lists: Record<string, string[]> = {
    tone: color.tones.map((x) => x.id),
    hue: color.hues.map((x) => x.id),
    neutral: color.neutrals.map((x) => x.id),
    substrate: color.substrates.map((x) => x.id),
    ink: color.inks.map((x) => x.id),
    inkPair: color.inkPairs.map((x) => x.id),
    inkTrio: color.inkTrios.map((x) => x.id),
    finish: color.finishes.map((x) => x.id),
    family: families,
    paletteCategory: j<{ categories: Named[] }>('palettes.json').categories.map((x) => x.id),
    voice: j<{ voices: Named[] }>('voices.json').voices.map((x) => x.id),
  }
  for (const [list, ids] of Object.entries(lists))
    for (const id of ids)
      for (const lang of LANGS)
        if (!names[list]?.[id]?.[lang]?.trim())
          err(d('names.json'), `${list} ${id}: no ${lang} name`)

  // Quiz copy (content.json): every text field in every language.
  type Copy = Record<string, unknown>
  for (const set of j<{ sets: Copy[] }>('content.json').sets)
    for (const key of [
      'name',
      'brand',
      'title',
      'subtitle',
      'buttons',
      'nav',
      'card',
      'list',
      'listMeta',
      'poster',
      'footer',
      'doc',
    ])
      for (const lang of LANGS)
        if (!(set[key] as Copy | undefined)?.[lang])
          err(d('content.json'), `${String(set.id)}.${key}: no ${lang} text`)

  checkFragments(root, issues, styleById, opts)
  // Every catalogue style has a fragment in every language (M7; B24: no silent English fallback).
  for (const s of styles)
    for (const lang of LANGS)
      if (!existsSync(join(root, 'ai/prompts', lang, 'style', `${s.id}.md`)))
        issues.push({
          level: 'error',
          where: `ai/prompts/${lang}/style/${s.id}.md`,
          message: 'missing fragment for a catalogue style',
        })
  checkKeywords(
    root,
    styles.map((s) => s.id),
    [...poleOfTag.keys()],
    err,
  )
  // Synonym groups (search): English words pick the styles, so each group needs some.
  readJson<Record<string, string[]>[]>('data/synonyms.json', root).forEach((g, i) => {
    if (!g.en?.length) err('data/synonyms.json', `group ${i}: no English words`)
    for (const lang of Object.keys(g))
      if (lang !== 'en' && !existsSync(join(root, 'data/names', `${lang}.json`)))
        err('data/synonyms.json', `group ${i}: no language ${lang} in data/names`)
  })
  // The category tree, facets and uses; a missing taxonomy file throws.
  const taxonomy = readJson<Taxonomy>('data/taxonomy.json', root)
  issues.push(...checkTaxonomy(taxonomy, styles as TaxonomyStyle[], TAXONOMY_LANGS))
  // The item libraries (step 2); a library is checked once its file exists.
  const categoryIds = new Set(
    taxonomy.categories.flatMap((c) => [c.id, ...c.children.map((k) => `${c.id}/${k.id}`)]),
  )
  issues.push(...checkItems(root, axes, categoryIds, ITEM_NAME_LANGS, VALUE_CHECKS))
  issues.push(
    ...checkDefaults(
      root,
      styles.map((s) => s.id),
      VALUE_CHECKS.colour!,
    ),
  )
  return issues
}

/** Fragment files: language parity, id/dimension, required sections, lengths (FRAGMENTS.md). */
function checkFragments(
  root: string,
  issues: Issue[],
  styleById: Map<string, Style>,
  opts: ValidateOptions,
): void {
  const base = join(root, 'ai/prompts')
  if (!existsSync(base)) return
  const all = new Map(
    [...loadFragments(root)].filter(([, f]) =>
      (AUTHORED_PROMPT_LANGS as readonly string[]).includes(f.lang),
    ),
  )
  const keysByLang = new Map<string, Set<string>>()
  for (const key of all.keys()) {
    const [lang, ...rest] = key.split('/')
    const set = keysByLang.get(lang!) ?? new Set<string>()
    set.add(rest.join('/'))
    keysByLang.set(lang!, set)
  }
  const union = new Set([...keysByLang.values()].flatMap((s) => [...s]))
  for (const lang of AUTHORED_PROMPT_LANGS) {
    const have = keysByLang.get(lang) ?? new Set<string>()
    for (const k of union) {
      if (!have.has(k) && (opts.release || (LANGS as readonly string[]).includes(lang)))
        issues.push({
          level: opts.release ? 'error' : 'warn',
          where: `ai/prompts/${lang}/${k}.md`,
          message: 'missing translation',
        })
    }
  }
  const bans = readJson<{ base: Named[]; hard: Named[]; conditional: Named[] }>(
    'data/bans.json',
    root,
  )
  const winnable = new Set([...bans.base, ...bans.conditional].map((b) => b.id))
  const hard = new Set(bans.hard.map((b) => b.id))
  for (const [key, f] of all) {
    const [, dim, id] = key.split('/') as [string, string, string]
    const where = `ai/prompts/${key}.md`
    if (f.id !== id) issues.push({ level: 'error', where, message: 'id must match the file name' })
    if (f.dimension !== dim)
      issues.push({ level: 'error', where, message: `dimension must be ${dim}` })
    const style = dim === 'style' ? styleById.get(id) : undefined
    if (dim === 'style' && !style)
      issues.push({ level: 'error', where, message: 'no such style in styles.json' })
    for (const i of checkFragment(where, f, {
      copyVoice: Boolean(style?.copyVoice),
      profession: style?.family === 'profession',
      winnable,
      hard,
    }))
      issues.push(i)
  }
}
