// SPDX-License-Identifier: Apache-2.0
/** Parse and check design fragments (docs/handoff/design/FRAGMENTS.md). Build-time only. */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  DATA_ONLY_LANGS,
  PROMPT_LANGS,
  contentLanguage,
  isLang,
  type DataLang,
} from '../../src/core/i18n'
import {
  headingsOf,
  requiredSections,
  type Fragment,
  type FragmentDimension,
  type FragmentLookup,
  type SectionKey,
} from '../../src/core/fragments'
import { splitFrontMatter } from './content'
import { parse as parseYaml } from 'yaml'

export const FRAGMENT_ROOT = 'ai/prompts'

export function parseFragment(text: string, lang: DataLang): Fragment {
  const { frontMatter, body } = splitFrontMatter(text)
  const fm = (parseYaml(frontMatter) ?? {}) as Record<string, unknown>
  const byHeading = new Map(Object.entries(headingsOf(lang)).map(([k, h]) => [h, k as SectionKey]))
  const sections: Fragment['sections'] = []
  let current: { key: SectionKey; heading: string; lines: string[] } | null = null
  const flush = () => {
    if (current)
      sections.push({
        key: current.key,
        heading: current.heading,
        body: current.lines.join('\n').trim(),
      })
  }
  for (const line of body.split('\n')) {
    const m = /^## (.+)$/.exec(line)
    if (m) {
      flush()
      const heading = m[1]!.trim()
      const key = byHeading.get(heading)
      if (!key) throw new Error(`unknown heading "${heading}" for ${lang}`)
      current = { key, heading, lines: [] }
    } else current?.lines.push(line)
  }
  flush()
  return {
    id: String(fm.id),
    dimension: fm.dimension as FragmentDimension,
    lang,
    name: String(fm.name ?? ''),
    summary: String(fm.summary ?? ''),
    ...(fm.swatch ? { swatch: fm.swatch as string[] } : {}),
    ...(fm.winsBack ? { winsBack: fm.winsBack as string[] } : {}),
    ...(fm.finish ? { finish: fm.finish as string[] } : {}),
    ...(fm.tier ? { tier: fm.tier as 'full' | 'short' } : {}),
    ...(fm.source ? { source: fm.source as Record<string, string> } : {}),
    sections,
  }
}

/**
 * Every fragment on disk, keyed `lang/dimension/id`: the authored languages by default, each
 * of which must exist; a data-only language (DATA_ONLY_LANGS) may be missing or partial.
 */
export function loadFragments(
  root: string,
  langs: readonly DataLang[] = PROMPT_LANGS,
): Map<string, Fragment> {
  const out = new Map<string, Fragment>()
  for (const lang of langs) {
    const dir = join(root, FRAGMENT_ROOT, contentLanguage(lang))
    if (!existsSync(dir)) {
      if ((DATA_ONLY_LANGS as readonly string[]).includes(lang)) continue
      throw new Error(`${FRAGMENT_ROOT}/${lang}: missing fragment language`)
    }
    for (const dim of readdirSync(dir)) {
      for (const file of readdirSync(join(dir, dim))) {
        if (!file.endsWith('.md')) continue
        let f: Fragment
        try {
          f = parseFragment(readFileSync(join(dir, dim, file), 'utf8'), contentLanguage(lang))
        } catch (e) {
          throw new Error(`${lang}/${dim}/${file}: ${(e as Error).message}`, { cause: e })
        }
        out.set(`${lang}/${dim}/${file.replace(/\.md$/, '')}`, f)
      }
    }
  }
  return out
}

/** A fragment field: `name`, `summary` or a section's body. */
export type FragmentField = 'name' | 'summary' | SectionKey

export function fieldOf(f: Fragment | null | undefined, field: FragmentField): string {
  if (!f) return ''
  if (field === 'name' || field === 'summary') return f[field]
  return f.sections.find((s) => s.key === field)?.body ?? ''
}

/**
 * A field in a language, else in English: a translation may be partial (stylepick.md 8.1,
 * Style data translations), and an empty or missing field never empties a prompt.
 */
export function localField(
  map: Map<string, Fragment>,
  lang: DataLang,
  dim: string,
  id: string,
  field: FragmentField,
): string {
  return (
    fieldOf(map.get(`${lang}/${dim}/${id}`), field) || fieldOf(map.get(`en/${dim}/${id}`), field)
  )
}

export function lookupFrom(map: Map<string, Fragment>): FragmentLookup {
  return (lang, dim, id) => map.get(`${lang}/${dim}/${id}`) ?? null
}

/** Length of a fragment's text: CJK characters for Chinese, words otherwise (FRAGMENTS.md section 3). */
export function fragmentLength(f: Fragment): number {
  const text = f.sections
    .filter((s) => s.key !== 'prompt')
    .map((s) => s.body)
    .join(' ')
  if (contentLanguage(f.lang) === 'zh') return [...text].filter((c) => /[㐀-鿿]/.test(c)).length
  return text.split(/\s+/).filter(Boolean).length
}

const LIMITS: Record<string, Record<'zh' | 'words', [number, number]>> = {
  'style-full': { zh: [250, 400], words: [180, 300] },
  'style-short': { zh: [80, 150], words: [60, 110] },
  // Short fragments with a fifth section (Copy voice, Beyond the convention): DECISIONS B29.
  'style-short-plus': { zh: [100, 200], words: [75, 140] },
  base: { zh: [150, 400], words: [110, 300] },
  other: { zh: [60, 150], words: [45, 110] },
}

export interface FragmentIssue {
  where: string
  message: string
  level: 'error' | 'warn'
}

export function checkFragment(
  key: string,
  f: Fragment,
  opts: { copyVoice: boolean; profession: boolean; winnable: Set<string>; hard: Set<string> },
): FragmentIssue[] {
  const issues: FragmentIssue[] = []
  const err = (message: string) => issues.push({ where: key, message, level: 'error' })
  const warn = (message: string) => issues.push({ where: key, message, level: 'warn' })
  if (!f.name) err('name is empty')
  if (!f.summary) err('summary is empty')
  const want = requiredSections({
    dimension: f.dimension,
    tier: f.tier,
    copyVoice: opts.copyVoice,
    profession: opts.profession,
  })
  const got = f.sections.map((s) => s.key)
  if (JSON.stringify(got) !== JSON.stringify(want))
    err(`sections must be ${want.join(', ')} (found ${got.join(', ')})`)
  for (const s of f.sections) if (!s.body) err(`section "${s.heading}" is empty`)
  if (f.dimension === 'style') {
    if (!f.tier) err('tier must be full or short')
    if (
      !Array.isArray(f.swatch) ||
      f.swatch.length < 3 ||
      f.swatch.length > 5 ||
      f.swatch.some((c) => !/^#[0-9A-Fa-f]{6}$/.test(c))
    )
      err('swatch needs 3–5 #RRGGBB colours')
    if (!Array.isArray(f.winsBack)) err('winsBack must be a list (may be empty)')
    for (const w of f.winsBack ?? []) {
      if (opts.hard.has(w)) err(`winsBack ${w} is a hard ban and cannot be won back`)
      else if (!opts.winnable.has(w)) err(`winsBack ${w} is not a ban id`)
    }
    if (!Array.isArray(f.finish) || !f.finish.length) err('finish must list at least one finish')
    const prompt = f.sections.find((s) => s.key === 'prompt')?.body ?? ''
    // translated patterns are allowed (owner decision, 2026-11-08); {subject} stays once
    if (prompt.split('{subject}').length !== 2)
      err('image prompt template must contain {subject} exactly once')
  }
  // Length budgets in FRAGMENTS.md apply to the authored UI languages only.
  if (!isLang(f.lang)) return issues
  const kind =
    f.dimension === 'style'
      ? `style-${f.tier}${f.tier === 'short' && (opts.copyVoice || opts.profession) ? '-plus' : ''}`
      : f.dimension === 'base'
        ? 'base'
        : 'other'
  const [lo0, hi0] = LIMITS[kind]![contentLanguage(f.lang) === 'zh' ? 'zh' : 'words']
  // French runs about 15% longer than English for the same content.
  const [lo, hi] = f.lang === 'fr' ? [lo0, Math.round(hi0 * 1.15)] : [lo0, hi0]
  const n = fragmentLength(f)
  if (n < lo * 0.8 || n > hi * 1.2) err(`length ${n} is far outside ${lo}–${hi}`)
  else if (n < lo || n > hi) warn(`length ${n} is outside ${lo}–${hi}`)
  return issues
}
