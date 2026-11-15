// SPDX-License-Identifier: MIT
/**
 * Auto-animate v2 over templates (docs/spec/motion.md, 7; AUTHORING.md, Auto-animate): run
 * by `tools/auto-animate.mjs --v2`. Plans every template asked for with the family
 * choreographer, writes the plan into each file in its own formatting (unless
 * `--dry-run`), validates it, and with `--report` writes the dry-run report: per family
 * and category, the effects chosen now (with fallbacks) and later (when every id exists).
 */
import './lib/ts-imports.mjs'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const { hasParallax, loadMotionContext, parallaxSet, planTemplateV2, writePlanV2 } =
  await import('./auto-animate-core.mjs')
const { loadCatalog, validateTemplate } = await import('../scripts/validate-core.mjs')
const { everyEffect } = await import('../../artboard/src/animation/choreograph.ts')
const ROOT = join(import.meta.dirname, '..')
const DIR = join(ROOT, 'templates')

const args = process.argv.slice(2).filter((a) => a !== '--v2')
const flag = (k) => {
  const i = args.indexOf(k)
  return i >= 0 && !!args.splice(i, 1)
}
const opt = (k) => {
  const i = args.indexOf(k)
  return i >= 0 ? args.splice(i, 2)[1] : undefined
}
const dry = flag('--dry-run')
const all = flag('--all')
const familyArg = opt('--family')
const categoryArg = opt('--category')
const excludeArg = opt('--exclude')
const reportArg = opt('--report')
// a path on any system, or a bare id
const ids = args.map((a) => /** @type {string} */ (a.split(/[\\/]/).pop()).replace(/\.json$/, ''))
if (!all && !ids.length && !categoryArg && !familyArg) {
  console.error(
    'usage: node tools/auto-animate.mjs --v2 [<id…>] [--all] [--category <a,b>] [--family <id>] [--exclude <list.json>] [--dry-run] [--report <file.md>]',
  )
  process.exit(2)
}
const excluded = new Set(
  excludeArg
    ? JSON.parse(readFileSync(excludeArg, 'utf8')).map((e) =>
        String(typeof e === 'string' ? e : (e.template ?? e.id)).replace(/\.json$/, ''),
      )
    : [],
)

// every template: the parallax share is drawn over all of them, whatever is asked for
const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .sort()
const items = files.map((f) => {
  const text = readFileSync(join(DIR, f), 'utf8')
  return { file: f, text, t: JSON.parse(text) }
})
const ctx = loadMotionContext()
const parallax = parallaxSet(
  items.map((i) => i.t),
  ctx,
)
const categories = new Set(categoryArg ? categoryArg.split(',').map((c) => c.trim()) : [])
let chosen = items.filter(
  (i) =>
    all ||
    ids.includes(i.t.id) ||
    categories.has(i.t.category) ||
    (familyArg && !ids.length && !categories.size),
)
for (const id of ids)
  if (!items.some((i) => i.t.id === id)) {
    console.error(`no template ${id}`)
    process.exit(2)
  }
chosen = chosen.filter((c) => !excluded.has(c.t.id))
/** @typedef {ReturnType<typeof planTemplateV2>} Plan */
const plans = new Map(chosen.map((c) => [c, planTemplateV2(c.t, ctx, { parallax })]))
if (familyArg)
  chosen = chosen.filter((c) => /** @type {Plan} */ (plans.get(c)).family.family === familyArg)

const catalog = loadCatalog()
let invalid = 0
let changed = 0
const skips = {}
/** templates changed per category, for the dry run's summary */
const changedBy = {}
for (const c of chosen) {
  const plan = /** @type {Plan} */ (plans.get(c))
  if (plan.skip) {
    skips[plan.skip] = (skips[plan.skip] ?? 0) + 1
    continue
  }
  const out = writePlanV2(c.text, plan)
  if (out === c.text) continue
  let parsed
  try {
    parsed = JSON.parse(out)
  } catch (e) {
    // a write that broke the JSON counts as invalid; the file stays as it was
    invalid++
    console.error(`✗ ${c.t.id}: ${/** @type {Error} */ (e).message}`)
    continue
  }
  const errors = validateTemplate(parsed, c.file, catalog, [])
  if (errors.length) {
    invalid++
    console.error(`✗ ${c.t.id}: ${errors.slice(0, 3).join('; ')}`)
    continue
  }
  changed++
  changedBy[c.t.category] = (changedBy[c.t.category] ?? 0) + 1
  if (!dry) writeFileSync(join(DIR, c.file), out)
  else if (chosen.length <= 40) console.log(`· ${c.t.id}  ${plan.family.family} ${plan.level}`)
}
console.log(
  `${dry ? 'would change' : 'changed'} ${changed} template(s) of ${chosen.length}; skipped ${JSON.stringify(skips)}`,
)
console.log(
  `by category: ${Object.entries(changedBy)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k} ${v}`)
    .join(', ')}`,
)

if (reportArg) {
  const later = new Map(
    chosen.map((c) => [c, planTemplateV2(c.t, ctx, { parallax, registered: everyEffect })]),
  )
  writeFileSync(reportArg, report(chosen, plans, later))
  console.log(`report: ${reportArg}`)
}
if (invalid) {
  console.error(`${invalid} template(s) would not validate: left as they were`)
  process.exitCode = 1
}

/** the dry-run report (docs/spec/motion.md, 7.9) */
function report(list, now, later) {
  const add = (o, k, n = 1) => (o[k] = (o[k] ?? 0) + n)
  const top = (o, n = 6) =>
    Object.entries(o)
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .slice(0, n)
      .map(([k, v]) => `${k} ${v}`)
      .join(', ') || '–'
  const cats = {}
  const fams = {}
  const fallbacks = {}
  for (const c of list) {
    const a = now.get(c)
    const b = later.get(c)
    const cat = (cats[c.t.category] ??= {
      n: 0,
      animated: 0,
      skip: {},
      parallax: 0,
      pictures: 0,
      now: {},
      later: {},
    })
    cat.n++
    if (a.skip) add(cat.skip, a.skip)
    else if (a.level === 'none') add(cat.skip, 'earlier motion taken off')
    else if (a.level === 'hover') add(cat.skip, 'hover only')
    else {
      cat.animated++
      if (a.pictured && ['full', 'intro'].includes(a.level)) {
        cat.pictures++
        if (hasParallax(a, true)) cat.parallax++
        if (hasParallax(a)) cat.parallaxNow = (cat.parallaxNow ?? 0) + 1
      }
      for (const [k, v] of Object.entries(a.report.written)) add(cat.now, k, v)
      for (const [k, v] of Object.entries(b.report.intended)) add(cat.later, k, v)
    }
    const fam = (fams[a.family.family] ??= {
      n: 0,
      animated: 0,
      cats: {},
      palette: {},
      now: {},
      later: {},
      fallbacks: {},
    })
    fam.n++
    add(fam.cats, c.t.category)
    if (!a.skip && !['none', 'hover'].includes(a.level)) {
      fam.animated++
      add(fam.palette, Object.values(a.palette).join(' · '))
      for (const [k, v] of Object.entries(a.report.written)) add(fam.now, k, v)
      for (const [k, v] of Object.entries(b.report.intended)) add(fam.later, k, v)
      for (const [k, v] of Object.entries(a.report.fallbacks)) {
        add(fam.fallbacks, `${k}→${v}`)
        add(fallbacks, `${k} → ${v}`)
      }
    }
  }
  const lines = [
    '<!-- SPDX-License-Identifier: MIT -->',
    '',
    '# Auto-animate v2: dry-run report',
    '',
    `Generated by \`node tools/auto-animate.mjs --v2 --all --dry-run --report <file>\` over ${list.length} templates (docs/spec/motion.md, 7.10). "Now" is what would be written with the effects registered today (unbuilt ids play as their fallback, 9.3); "later" is what the plan asks for once every id exists. Counts are element effects, transitions and camera moves summed over the templates' pages.`,
    '',
    '## By category',
    '',
    '| Category | Templates | Animated | Not animated | Parallax: of animated with pictures (now) | Now: most written | Later: most chosen |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ]
  for (const [k, v] of Object.entries(cats).sort((a, b) => b[1].n - a[1].n))
    lines.push(
      `| ${k} | ${v.n} | ${v.animated} | ${top(v.skip, 4)} | ${v.pictures ? `${Math.round((v.parallax / v.pictures) * 100)} % of ${v.pictures} (${Math.round(((v.parallaxNow ?? 0) / v.pictures) * 100)} %)` : '–'} | ${top(v.now)} | ${top(v.later)} |`,
    )
  lines.push(
    '',
    '## By family',
    '',
    '| Family | Templates (animated) | Categories | Palette (S · T · P · X · X2 · L) | Now: most written | Later: most chosen | Fallbacks now |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  )
  for (const [k, v] of Object.entries(fams).sort((a, b) => b[1].n - a[1].n))
    lines.push(
      `| \`${k}\` | ${v.n} (${v.animated}) | ${top(v.cats, 4)} | ${top(v.palette, 2)} | ${top(v.now)} | ${top(v.later)} | ${top(v.fallbacks, 5)} |`,
    )
  lines.push(
    '',
    '## Fallbacks in use now',
    '',
    'Intended id → what is written until it is registered, and in how many templates.',
    '',
  )
  for (const [k, v] of Object.entries(fallbacks).sort((a, b) => b[1] - a[1]))
    lines.push(`- \`${k}\`: ${v}`)
  lines.push('')
  return lines.join('\n')
}
