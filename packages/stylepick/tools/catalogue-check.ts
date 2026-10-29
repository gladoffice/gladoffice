// SPDX-License-Identifier: Apache-2.0
/**
 * Check a catalogue scope file (tasks/claude/catalogue/styles-<scope>.json) and the fragments of
 * its ids as if they were already merged into data/styles.json (M7). Also checks the
 * fragments of existing ids passed with --ids a,b,c. Exit code 1 on errors.
 *
 *   bun tools/catalogue-check.ts tasks/claude/catalogue/styles-sea.json
 *   bun tools/catalogue-check.ts --ids batik,songket
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { iso31661 } from 'iso-3166'
import { AUTHORED_PROMPT_LANGS as LANGS } from '../src/core/i18n'
import { checkFragment, parseFragment, FRAGMENT_ROOT } from './lib/fragments'
import { ROOT, readJson } from './lib/data'

interface Style {
  id: string
  family: string
  name: { zh: string; en: string }
  core?: boolean
  tags: string[]
  temperament: Record<string, number>
  temperamentStatus: string
  prompt: string
  method: string
  regions: string[]
  breadth: string
  stimulus: boolean
  batch: number | null
  copyVoice?: boolean
  novelty?: boolean
  _covers?: string | null
  _mapExisting?: string
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const args = process.argv.slice(2)
const errors: string[] = []
const warns: string[] = []
const err = (w: string, m: string) => errors.push(`${w}: ${m}`)
const warn = (w: string, m: string) => warns.push(`${w}: ${m}`)

const existing = readJson<Style[]>('data/styles.json')
const byId = new Map(existing.map((s) => [s.id, s]))
const families = readJson<{ id: string }[]>('data/families.json').map((f) => f.id)
const axes = readJson<{ axes: { id: string; poles: { value: number; en: string }[] }[] }>(
  'data/temperament.json',
).axes
const poleLabel = new Map<string, [string, number]>()
for (const a of axes)
  for (const p of a.poles) poleLabel.set(`${a.id}-${p.en}`, [a.id, Math.sign(p.value)])
const iso = new Set(iso31661.map((c) => c.alpha2))
const lists: Record<string, Set<string>> = {}
for (const l of ['art-movements', 'literary-movements', 'professions'])
  lists[l] = new Set(readJson<{ en: string }[]>(`data/coverage/${l}.json`).map((x) => x.en))

let ids: string[] = []
const idsArg = args.indexOf('--ids')
if (idsArg >= 0) {
  ids = (args[idsArg + 1] ?? '').split(',').filter(Boolean)
  for (const id of ids) if (!byId.has(id)) err(id, 'not in styles.json')
} else {
  const file = args[0]
  if (!file || !existsSync(file)) {
    console.error('usage: bun tools/catalogue-check.ts <scope.json> | --ids a,b')
    process.exit(2)
  }
  const entries = JSON.parse(readFileSync(file, 'utf8')) as Style[]
  // ids in other scope files
  const dir = join(ROOT, 'tasks/claude/catalogue')
  const others = new Map<string, string>()
  for (const f of readdirSync(dir).filter((f) => /^styles-.*\.json$/.test(f))) {
    if (join(dir, f) === join(ROOT, file) || f === file.split('/').pop()) continue
    try {
      for (const s of JSON.parse(readFileSync(join(dir, f), 'utf8')) as Style[])
        if (!s._mapExisting) others.set(s.id, f)
    } catch {
      /* another agent may be mid-write */
    }
  }
  const seen = new Set<string>()
  for (const s of entries) {
    const w = s.id ?? '(no id)'
    if (s._mapExisting) {
      const [l, en] = s._mapExisting.split(/:(.*)/s)
      if (!lists[l!]?.has(en!)) err(w, `_mapExisting ${s._mapExisting} is not a list item`)
      if (!byId.has(s.id)) err(w, '_mapExisting points at an id not in styles.json')
      continue
    }
    if (!SLUG.test(s.id ?? '')) err(w, 'id must be kebab-case')
    if (byId.has(s.id)) err(w, 'id already exists in styles.json')
    if (others.has(s.id)) err(w, `id also used in ${others.get(s.id)}`)
    if (seen.has(s.id)) err(w, 'duplicate id in this file')
    seen.add(s.id)
    if (!families.includes(s.family)) err(w, `unknown family ${s.family}`)
    if (!s.name?.zh || !s.name?.en) err(w, 'name needs zh and en')
    if (s.core !== false) err(w, 'core must be false')
    const t = s.temperament ?? {}
    if (Object.keys(t).length !== axes.length || axes.some((a) => typeof t[a.id] !== 'number'))
      err(w, 'temperament needs all 8 axes')
    for (const [k, v] of Object.entries(t))
      if (!Number.isInteger(v) || v < -2 || v > 2)
        err(w, `temperament ${k} must be an integer −2..2`)
    if (s.temperamentStatus !== 'draft-scored') err(w, 'temperamentStatus must be draft-scored')
    if (!Array.isArray(s.tags) || s.tags.length < 2 || s.tags.length > 3) err(w, 'tags: 2–3')
    for (const tag of s.tags ?? []) {
      const p = poleLabel.get(tag)
      if (!p) err(w, `unknown tag ${tag}`)
      else if (Math.sign(t[p[0]] ?? 0) !== p[1] || Math.abs(t[p[0]] ?? 0) < 1)
        err(w, `tag ${tag} disagrees with temperament ${p[0]}=${t[p[0]]}`)
    }
    if ('novelty' in s && s.novelty !== true) err(w, 'novelty is true or absent')
    if (!s.prompt || /[㐀-鿿]/.test(s.prompt)) err(w, 'prompt must be an English sentence')
    if (!['image', 'image+pixelate', 'code'].includes(s.method))
      err(w, `unknown method ${s.method}`)
    if (s.breadth !== 'general' && s.breadth !== 'niche') err(w, 'breadth general|niche')
    for (const r of s.regions ?? []) if (!iso.has(r)) err(w, `region ${r} is not ISO alpha-2`)
    if (s.stimulus !== false || s.batch !== null) err(w, 'stimulus false, batch null')
    if (s.family === 'literature' && s.copyVoice !== true)
      err(w, 'literature needs copyVoice: true')
    if (s._covers) {
      const [l, en] = s._covers.split(/:(.*)/s)
      if (!lists[l!]?.has(en!)) err(w, `_covers ${s._covers} is not a list item`)
    }
    byId.set(s.id, s)
    ids.push(s.id)
  }
}

const bans = readJson<{
  base: { id: string }[]
  hard: { id: string }[]
  conditional: { id: string }[]
}>('data/bans.json')
const winnable = new Set([...bans.base, ...bans.conditional].map((b) => b.id))
const hard = new Set(bans.hard.map((b) => b.id))
for (const id of ids) {
  const style = byId.get(id)
  const prompts = new Set<string>()
  const swatches = new Set<string>()
  for (const lang of LANGS) {
    const path = join(ROOT, FRAGMENT_ROOT, lang, 'style', `${id}.md`)
    const where = `${FRAGMENT_ROOT}/${lang}/style/${id}.md`
    if (!existsSync(path)) {
      err(where, 'missing')
      continue
    }
    const f = parseFragment(readFileSync(path, 'utf8'), lang)
    if (f.id !== id) err(where, 'id must match the file name')
    if (f.dimension !== 'style') err(where, 'dimension must be style')
    for (const i of checkFragment(where, f, {
      copyVoice: Boolean(style?.copyVoice),
      profession: style?.family === 'profession',
      winnable,
      hard,
    }))
      (i.level === 'error' ? errors : warns).push(`${i.where}: ${i.message}`)
    prompts.add(f.sections.find((s) => s.key === 'prompt')?.body.trim() ?? '')
    swatches.add(JSON.stringify(f.swatch))
    const limit = lang === 'zh' ? 40 : lang === 'fr' ? 28 : 25
    const n = lang === 'zh' ? [...(f.summary ?? '')].length : (f.summary ?? '').split(/\s+/).length
    if (n > limit)
      warn(where, `summary is ${n} ${lang === 'zh' ? 'characters' : 'words'} (max ${limit})`)
  }
  if (prompts.size > 1) err(id, 'image prompt template differs between languages')
  if (swatches.size > 1) err(id, 'swatch differs between languages')
}

for (const w of warns) console.log(`WARN  ${w}`)
for (const e of errors) console.log(`ERROR ${e}`)
console.log(`${ids.length} ids checked: ${errors.length} errors, ${warns.length} warnings`)
process.exit(errors.length ? 1 : 0)
