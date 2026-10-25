// SPDX-License-Identifier: Apache-2.0
import { href } from './paths'
/**
 * The compiler (design SPEC section 11): profile + fragment library + calculation + fixed
 * templates → STYLE.md, tokens.css, tokens.json, DESIGN.md, profile.json. No generation step:
 * the same profile always compiles to byte-identical files.
 */
import { isLang, SOURCE_LANG, type Lang, type PromptLang } from './i18n'
import { describeOklch } from './color'
import { DATA, styleById, type Vector } from './data'
import { POLES, section, type Fragment, type FragmentLookup } from './fragments'
import { derivePalette, type ColorChoice, type Palette, type Roles } from './palette'
import type { Profile } from './profile'
import { STRINGS, PROMPT_ONLY_RULES } from './strings'

/** A display name in `lang`, falling back to English (B24: no language is hard-coded). */
function localName(names: { en?: string } | undefined, lang: PromptLang): string | undefined {
  return (names as Partial<Record<PromptLang, string>> | undefined)?.[lang] ?? names?.en
}

export interface RecipeInfo {
  id: string
  title: Record<Lang, string>
  technique: string
  signatures: string[]
  perfWeight: 'light' | 'medium' | 'heavy'
  affinity: Partial<Vector> | null
}

export interface CompileInput {
  profile: Profile
  fragments: FragmentLookup
  recipes?: RecipeInfo[]
  /** The stack fragment in the profile's language, when a stack was chosen. */
  stackText?: string | null
  /** Main colour of the leading style's image, for the from-image scheme. */
  imageSwatch?: (styleId: string) => string[] | null
  origin?: string
}

export interface Products {
  'STYLE.md': string
  'tokens.css': string
  'tokens.json': string
  'DESIGN.md': string
  'profile.json': string
}

export interface Compiled {
  files: Products
  /** STYLE.md sections 1–8, attached to other cards' prompts (SPEC 13). */
  compact: string
  /** "Copy for AI": STYLE.md, tokens.css in a code block (reference image URLs are in STYLE.md). */
  copyText: string
  palette: Palette
  refs: { id: string; url: string; caption: string }[]
}

// --- fixed machine values ---------------------------------------------------------------

export const SHAPE_CSS: Record<
  string,
  { radius: string; control: string; border: string; shadow: string; surface: string }
> = {
  sharp: {
    radius: '0',
    control: '0',
    border: '1px solid var(--bd-ink)',
    shadow: 'none',
    surface: 'none',
  },
  soft: {
    radius: '14px',
    control: '12px',
    border: 'none',
    shadow: '0 8px 24px rgb(0 0 0 / 0.12)',
    surface: 'none',
  },
  pill: {
    radius: '20px',
    control: '999px',
    border: 'none',
    shadow: '0 2px 6px rgb(0 0 0 / 0.08)',
    surface: 'none',
  },
  ink: {
    radius: '6px',
    control: '6px',
    border: '2.5px solid var(--bd-ink)',
    shadow: 'none',
    surface: 'none',
  },
  brutal: {
    radius: '2px',
    control: '2px',
    border: '3px solid var(--bd-ink)',
    shadow: '4px 4px 0 var(--bd-ink)',
    surface: 'none',
  },
  paper: {
    radius: '4px',
    control: '4px',
    border: '1px solid var(--bd-ink-2)',
    shadow: '0 1px 2px rgb(0 0 0 / 0.06)',
    surface: 'paper-grain',
  },
  sketchy: {
    radius: '0',
    control: '0',
    border: 'none (drawn with rough.js)',
    shadow: 'none',
    surface: 'paper-grain',
  },
  pixel: {
    radius: '0',
    control: '0',
    border: '2px solid var(--bd-ink)',
    shadow: '2px 2px 0 var(--bd-ink)',
    surface: 'none',
  },
  glass: {
    radius: '16px',
    control: '12px',
    border: '1px solid rgb(255 255 255 / 0.35)',
    shadow: '0 8px 32px rgb(0 0 0 / 0.18)',
    surface: 'blur(16px)',
  },
}
export const MOTION_CSS: Record<string, { duration: string; easing: string; enter: string }> = {
  calm: { duration: '200ms', easing: 'ease-out', enter: 'opacity' },
  smooth: {
    duration: '320ms',
    easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    enter: 'opacity, translateY(12px)',
  },
  spring: {
    duration: '450ms',
    easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
    enter: 'opacity, scale(0.96)',
  },
  'stop-motion': { duration: '400ms', easing: 'steps(4)', enter: 'opacity, rotate(±1deg) seeded' },
  showcase: {
    duration: '600ms',
    easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
    enter: 'one signature element; everything else opacity only',
  },
}
const COLOR_BANS = ['ai-purple', 'cyan-neon-on-black', 'pure-black', 'tasteful-ai-palette']
/** Styles whose identity is symmetry (asymmetry-first does not apply). */
const SYMMETRIC = [
  'nianhua',
  'jianzhi',
  'islamic-geometric',
  'art-deco',
  'de-stijl',
  'papel-picado',
  'wycinanki',
  'moroccan-zellige',
  'kamon',
  'egyptian',
  'byzantine-ornament',
  'celtic',
  'dancheong',
]
/** Styles defined by density (one dominant move becomes one visual centre). */
const DENSE_STYLES = [
  'maximalism',
  'sticker-bomb',
  'memphis',
  'pattern-decoration',
  'kidcore',
  'victorian',
  'mcbling',
]
const FALLBACK_FONT: Record<'display' | 'body', string> = { display: 'serif', body: 'sans-serif' }
// Generic family to end each stack with, by the Latin face it follows.
const SERIF_FACES = ['Newsreader', 'Literata', 'Gloock', 'Zilla Slab', 'Shrikhand']
const SCRIPT_FACES = ['Caveat', 'Kaushan Script']
const genericOf = (face: string) =>
  SERIF_FACES.includes(face) ? 'serif' : SCRIPT_FACES.includes(face) ? 'cursive' : 'sans-serif'

const fmtHex = (hex: string) => {
  const [l, c, h] = describeOklch(hex)
  return `oklch(${l} ${c} ${h})`
}
const r1 = (x: number) => Math.round(x * 10) / 10

// --- helpers ----------------------------------------------------------------------------

function nameOf(
  f: FragmentLookup,
  lang: PromptLang,
  dim: Parameters<FragmentLookup>[1],
  id: string | null,
  fallback?: string,
): string {
  if (!id) return ''
  return f(lang, dim, id)?.name ?? fallback ?? id
}

function styleName(f: FragmentLookup, lang: PromptLang, id: string | null): string {
  if (!id) return ''
  const s = styleById.get(id)
  return f(lang, 'style', id)?.name ?? localName(s?.name, lang) ?? id
}

/** Build the palette input from the profile's colour choice. */
export function colorChoiceOf(
  p: Profile,
  fragments: FragmentLookup,
  imageSwatch?: (id: string) => string[] | null,
): ColorChoice {
  const scheme =
    DATA.color.schemes.find((s) => s.id === p.color.scheme.primary) ??
    DATA.color.schemes.find((s) => s.id === 'from-image')!
  const tone = DATA.color.tones.find((t) => t.id === p.color.tone) ?? null
  const neutral = DATA.color.neutrals.find((n) => n.id === p.color.neutral) ?? null
  const curated = p.color.palette
    ? DATA.palettes.palettes.find((x) => x.id === p.color.palette)
    : undefined
  const substrate = DATA.color.substrates.find((s) => s.id === p.color.substrate)?.hex ?? null
  const pair = DATA.color.inkPairs.find((x) => x.inks.join() === p.color.inks.join())
  const single = DATA.color.inks.find((x) => p.color.inks.length === 1 && x.hex === p.color.inks[0])
  const styleSwatch = p.style.primary
    ? (fragments(p.lang, 'style', p.style.primary)?.swatch ??
      fragments('en', 'style', p.style.primary)?.swatch)
    : undefined
  const imageColours = p.style.primary && imageSwatch ? imageSwatch(p.style.primary) : null
  return {
    scheme: scheme.id,
    kind: scheme.kind,
    tone: tone as ColorChoice['tone'],
    hue: p.color.hue,
    neutral: neutral as ColorChoice['neutral'],
    palette: curated?.colors ?? null,
    swatch:
      scheme.id === 'from-image' ? (imageColours ?? styleSwatch ?? null) : (styleSwatch ?? null),
    substrate,
    inks: p.color.inks,
    lightInkIndex: pair?.lightInkIndex ?? (single?.lightInk ? 0 : null),
    colorblindSafe: p.color.colorblindSafe,
  }
}

export function typeScale(energy: number): { ratio: number; steps: [string, number][] } {
  const ratio = Math.round((1.2 + ((energy - 1) / 9) * 0.3) * 1000) / 1000
  const names = ['sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl']
  return { ratio, steps: names.map((n, i) => [n, r1(16 * ratio ** (i - 1))]) }
}

export function spacingSteps(density: Profile['layout']['density']): number[] {
  const factor = density === 'sparse' ? 1.5 : density === 'dense' ? 0.7 : 1
  return [0.5, 1, 1.5, 2, 3, 4, 6, 8].map((m) => Math.round(8 * factor * m))
}

/** Recommended recipes for a signature technique (RECIPES.md section 4). */
export function recommendRecipes(
  recipes: RecipeInfo[],
  technique: string,
  t: Vector,
  n = 3,
): RecipeInfo[] {
  const weight = { light: 0, medium: 1, heavy: 2 } as const
  const cos = (a: Partial<Vector>) => {
    const keys = Object.keys(t) as (keyof Vector)[]
    const dot = keys.reduce((s, k) => s + (a[k] ?? 0) * t[k], 0)
    const na = Math.sqrt(keys.reduce((s, k) => s + (a[k] ?? 0) ** 2, 0))
    const nt = Math.sqrt(keys.reduce((s, k) => s + t[k] ** 2, 0))
    return na && nt ? dot / (na * nt) : 0
  }
  const score = (r: RecipeInfo) =>
    (r.signatures.includes(technique) ? 2 : 0) + (r.affinity ? cos(r.affinity) + 1 : 0)
  return [...recipes]
    .sort(
      (a, b) =>
        score(b) - score(a) ||
        weight[a.perfWeight] - weight[b.perfWeight] ||
        (a.id < b.id ? -1 : 1),
    )
    .slice(0, n)
}

function rolesTable(lang: PromptLang, r: Roles): string {
  const S = STRINGS[lang]
  const use: Record<keyof Roles, string> = {
    ground: '60%',
    panel: '20%',
    ink: '—',
    ink2: '—',
    accent: '10%',
    accent2: '5%',
  }
  const rows = (Object.keys(S.roleNames) as (keyof Roles)[]).map(
    (k) => `| ${S.roleNames[k]} | \`${r[k]}\` | \`${fmtHex(r[k])}\` | ${use[k]} |`,
  )
  return [`| ${S.tableHead.join(' | ')} |`, '| --- | --- | --- | --- |', ...rows].join('\n')
}

function inkFilterSvg(paper: string, ink: string): string {
  const ch = (hex: string) =>
    [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3))
  const [a, b] = [ch(ink), ch(paper)]
  return [
    '<svg width="0" height="0" aria-hidden="true"><filter id="bd-ink-map" color-interpolation-filters="sRGB">',
    '  <feColorMatrix type="saturate" values="0"/>',
    '  <feComponentTransfer>',
    `    <feFuncR type="table" tableValues="${a[0]} ${b[0]}"/>`,
    `    <feFuncG type="table" tableValues="${a[1]} ${b[1]}"/>`,
    `    <feFuncB type="table" tableValues="${a[2]} ${b[2]}"/>`,
    '  </feComponentTransfer>',
    '</filter></svg>',
  ].join('\n')
}

// --- the compiler ----------------------------------------------------------------------------

export function compile(input: CompileInput): Compiled {
  const p = input.profile
  const lang = p.lang
  const S = STRINGS[lang]
  // A bold name followed by its text: "**Name.** Body." / "**Name。**Body。"
  const lead = (name: string, ...body: (string | null | undefined)[]) =>
    `**${name}${S.stop}**${S.space}${body.filter(Boolean).join(S.space)}`.trimEnd()
  const avoidOf = (f: Fragment | null | undefined) => {
    const a = section(f, 'avoid')
    return a ? `${S.avoidLabel}${a}` : null
  }
  const F: FragmentLookup = (l, dim, id) => {
    if (!id) return null
    const f = input.fragments(l, dim, id)
    if (!f && l === lang) throw new Error(`Missing ${l} design fragment: ${dim}/${id}`)
    return f
  }
  const origin = input.origin ?? 'https://byeskills.com'
  const t = p.temperament

  const styleFrag = p.style.primary ? F(lang, 'style', p.style.primary) : null
  const style2Frag = p.style.secondary ? F(lang, 'style', p.style.secondary) : null
  const styleData = p.style.primary ? styleById.get(p.style.primary) : undefined
  const style2Data = p.style.secondary ? styleById.get(p.style.secondary) : undefined
  const voice = DATA.voices.voices.find((v) => v.id === p.typeVoice.primary) ?? null
  const palette = derivePalette(colorChoiceOf(p, F, input.imageSwatch))
  const shape = (p.shape.primary ? SHAPE_CSS[p.shape.primary] : null) ?? null
  const motion = (p.motion.primary ? MOTION_CSS[p.motion.primary] : null) ?? null
  const scale = typeScale(p.dials.energy)
  const space = spacingSteps(p.layout.density)
  const schemeId = p.color.scheme.primary
  const scheme = DATA.color.schemes.find((s) => s.id === schemeId)
  const dimName = (k: string) => S.dimNames[k] ?? k

  // Strongest temperament poles, for the direction line.
  const poles = (Object.keys(POLES) as (keyof Vector)[])
    .map((axis) => ({ axis, v: t[axis] }))
    .filter((x) => Math.abs(x.v) >= 1)
    .sort((a, b) => Math.abs(b.v) - Math.abs(a.v))
  const poleName = (axis: keyof Vector, v: number) => {
    const id = `${axis}-${POLES[axis]![v < 0 ? 0 : 1]}`
    return F(lang, 'temperament', id)?.name ?? id
  }

  // 1 Direction
  const sName = styleName(F, lang, p.style.primary)
  const s2Name = styleName(F, lang, p.style.secondary)
  const parts = [
    p.style.primary ? (p.style.secondary ? S.mix(sName, s2Name) : sName) : '',
    schemeId ? nameOf(F, lang, 'scheme', schemeId, localName(scheme, lang)) : '',
    voice ? nameOf(F, lang, 'voice', voice.id, localName(voice.name, lang)) : '',
    p.layout.primary
      ? S.layoutDensity(
          nameOf(F, lang, 'layout', p.layout.primary),
          nameOf(F, lang, 'density', p.layout.density),
        )
      : '',
    p.shape.primary ? nameOf(F, lang, 'shape', p.shape.primary) : '',
    poles.length
      ? S.poles(
          poles
            .slice(0, 2)
            .map((x) => poleName(x.axis, x.v).toLowerCase())
            .join(S.clauseJoin),
        )
      : '',
  ].filter(Boolean)
  const direction = parts.join(S.join) + S.end

  const out: string[] = []
  const h2 = (s: string) => out.push('', `## ${s}`, '')
  out.push(`# ${S.title}`, '')
  h2(S.sections.direction)
  out.push(direction, '', S.chosenByUser)

  // 2 Temperament
  h2(S.sections.temperament)
  if (!poles.length) out.push('—')
  for (const { axis, v } of poles) {
    const frag = F(lang, 'temperament', `${axis}-${POLES[axis]![v < 0 ? 0 : 1]}`)
    out.push(
      `- **${poleName(axis, v)}**${S.score(`${v > 0 ? '+' : ''}${v}`)}${frag ? [section(frag, 'tone'), section(frag, 'composition')].filter(Boolean).join(S.space) : ''}`.trimEnd(),
    )
  }

  // 3 Imagery
  h2(S.sections.imagery)
  out.push(S.mediumRule, '')
  if (styleFrag) {
    out.push(`### ${sName}`, '')
    for (const sec of styleFrag.sections.filter(
      (x) => !['prompt', 'copyVoice', 'beyond'].includes(x.key),
    ))
      out.push(lead(sec.heading, sec.body), '')
    const prompt = section(styleFrag, 'prompt')
    if (prompt)
      out.push(S.imagePrompt, '', prompt.startsWith('`') ? prompt : '`' + prompt + '`', '')
  } else if (styleData) {
    out.push(`### ${sName}`, '', styleData.prompt, '')
  }
  if (p.style.secondary) {
    out.push(
      `### ${S.accent(s2Name)}`,
      '',
      `${S.accentLead}${S.space}${section(style2Frag, 'accent') ?? style2Data?.prompt ?? ''}`,
      '',
    )
  }
  const wonBack = new Set([
    ...(styleFrag?.winsBack ??
      F('en', 'style', p.style.primary ?? '')?.winsBack ??
      DATA.bans.winsBackExamples[p.style.primary ?? ''] ??
      []),
    ...(DATA.shapes.find((s) => s.id === p.shape.primary)?.winsBack ?? []),
  ])
  const gate = !isLang(lang)
    ? PROMPT_ONLY_RULES[lang].svg
    : (
        DATA.bans.svgQualityGate as unknown as Record<
          Lang,
          { mustRender: string; checks: string[]; onFail: string }
        >
      )[lang]
  if (wonBack.has('svg-illustration')) {
    out.push(
      S.svgAllowed,
      '',
      gate.mustRender,
      '',
      ...gate.checks.map((c) => `- ${c}`),
      '',
      gate.onFail,
    )
  } else out.push(S.svgDefault)

  // 4 Colour
  h2(S.sections.color)
  const schemeFrag = schemeId ? F(lang, 'scheme', schemeId) : null
  if (schemeFrag)
    out.push(lead(schemeFrag.name, section(schemeFrag, 'howToUse'), avoidOf(schemeFrag)), '')
  const toneFrag = p.color.tone ? F(lang, 'tone', p.color.tone) : null
  if (toneFrag) out.push(lead(toneFrag.name, section(toneFrag, 'howToUse'), avoidOf(toneFrag)), '')
  out.push(
    S.defaultMode(p.color.mode),
    '',
    `### ${S.lightSet}`,
    '',
    rolesTable(lang, palette.light),
    '',
    `### ${S.darkSet}`,
    '',
    rolesTable(lang, palette.dark),
    '',
  )
  out.push(
    `| ${S.contrastHead.join(' | ')} |`,
    '| --- | ---: | ---: |',
    ...palette.contrast.map((c) => `| ${c.pair} | ${c.light.toFixed(2)} | ${c.dark.toFixed(2)} |`),
    '',
  )
  if (scheme?.kind === 'limited') {
    out.push(S.limitedRoles, '')
    if (palette.extraInks.length)
      out.push(`${palette.extraInks.map((x) => `\`${x}\``).join(', ')}`, '')
    if (schemeId !== 'bw')
      out.push('```html', inkFilterSvg(palette.light.ground, palette.light.accent), '```', '')
  }
  for (const fin of p.color.finish) {
    const ff = F(lang, 'finish', fin)
    if (ff && fin !== 'matte')
      out.push(lead(`${S.finishes}: ${ff.name}`, section(ff, 'howToUse')), '')
  }
  out.push(
    `### ${S.semantic}`,
    '',
    ...(Object.keys(palette.semantic) as (keyof Palette['semantic'])[]).map(
      (k) =>
        `- ${S.semanticNames[k]}: \`${palette.semantic[k].light}\` / \`${palette.semantic[k].dark}\``,
    ),
    '',
  )
  out.push(
    `### ${S.charts}`,
    '',
    `- ${S.categorical}: ${palette.chart.categorical.map((x) => `\`${x}\``).join(' ')}`,
    `- ${S.sequential}: ${palette.chart.sequential.map((x) => `\`${x}\``).join(' ')}`,
    `- ${S.diverging}: ${palette.chart.diverging.map((x) => `\`${x}\``).join(' ')}`,
    '',
  )
  const cvdIssues = palette.cvd.filter((c) => c.pairs.length)
  out.push(
    cvdIssues.length
      ? cvdIssues
          .map((c) =>
            S.cvdWarn(
              S.cvdNames[c.deficiency],
              c.pairs.map(([a, b]) => `${a + 1}/${b + 1}`).join(', '),
            ),
          )
          .join(' ')
      : S.cvdOk,
  )

  // 5 Type
  h2(S.sections.type)
  if (voice) {
    const vf = F(lang, 'voice', voice.id)
    if (vf) out.push(lead(vf.name, section(vf, 'howToUse'), avoidOf(vf)), '')
    out.push(
      `- ${S.display}: ${voice.latin.display}`,
      `- ${S.body}: ${voice.latin.body}`,
      `- ${S.cjk}: ${voice.cjk.display} / ${voice.cjk.body}`,
      `- ${S.mono}: ${DATA.voices.mono.latin} / ${DATA.voices.mono.cjk}`,
      '',
    )
    if (p.typeVoice.secondary) {
      const v2 = DATA.voices.voices.find((v) => v.id === p.typeVoice.secondary)
      if (v2)
        out.push(
          S.secondaryVoice(F(lang, 'voice', v2.id)?.name ?? localName(v2.name, lang) ?? v2.id),
          '',
        )
    }
  }
  out.push(S.scale(scale.ratio), '', scale.steps.map(([n, px]) => `${n} ${px}`).join(' · '))

  // 6 Layout and spacing
  h2(S.sections.layout)
  for (const [dim, id] of [
    ['layout', p.layout.primary],
    ['density', p.layout.density],
  ] as const) {
    const lf = id ? F(lang, dim, id) : null
    if (lf) out.push(lead(lf.name, section(lf, 'howToUse'), avoidOf(lf)), '')
  }
  out.push(
    S.dials(p.dials.variance, p.dials.density, p.dials.energy),
    '',
    `${S.spacing} ${space.join(' ')}`,
  )

  // 7 Components and materials
  h2(S.sections.components)
  if (p.shape.primary && shape) {
    const sf = F(lang, 'shape', p.shape.primary)
    if (sf) out.push(lead(sf.name, section(sf, 'howToUse'), avoidOf(sf)), '')
    out.push(
      '```css',
      `.card { border-radius: var(--bd-radius); border: var(--bd-border); box-shadow: var(--bd-shadow); background: var(--bd-panel); }`,
      `button, input { border-radius: var(--bd-radius-control); }`,
      '```',
    )
  } else out.push('—')

  // 8 Motion
  h2(S.sections.motion)
  if (p.motion.primary && motion) {
    const mf = F(lang, 'motion', p.motion.primary)
    if (mf) out.push(lead(mf.name, section(mf, 'howToUse'), avoidOf(mf)), '')
    out.push(
      `- duration: ${motion.duration}`,
      `- easing: \`${motion.easing}\``,
      `- enter: ${p.motion.primary === 'showcase' && !isLang(lang) ? PROMPT_ONLY_RULES[lang].showcaseEnter : motion.enter}`,
      '',
    )
    if (p.motion.primary === 'showcase' && p.motion.signatureTechnique) {
      const tech = DATA.motion.signatureTechniques.find((x) => x.id === p.motion.signatureTechnique)
      const tf = F(lang, 'motion', `signature-${p.motion.signatureTechnique}`)
      if (tech) {
        out.push(S.signature(tf?.name ?? tech.id, tech.card), S.showcaseCard, '')
        if (tf) out.push([section(tf, 'howToUse'), avoidOf(tf)].filter(Boolean).join(S.space), '')
        const recs = recommendRecipes(input.recipes ?? [], tech.id, t)
        if (recs.length)
          out.push(
            S.recipes,
            ...recs.map(
              (r) =>
                `- ${isLang(lang) ? r.title[lang] : r.id}: ${origin}${href(isLang(lang) ? lang : SOURCE_LANG, `/recipes/${r.id}`)}`,
            ),
            '',
          )
      }
    }
    out.push(S.reducedMotion)
  } else out.push('—')
  const compactEnd = out.length

  // 9 Copy voice
  h2(S.sections.copy)
  const voices = poles
    .map(({ axis, v }) =>
      section(F(lang, 'temperament', `${axis}-${POLES[axis]![v < 0 ? 0 : 1]}`), 'copyVoice'),
    )
    .filter(Boolean) as string[]
  const litVoice = [styleFrag, style2Frag]
    .map((f) => section(f, 'copyVoice'))
    .filter(Boolean) as string[]
  out.push(
    ...(voices.length || litVoice.length ? [...litVoice, ...voices].map((x) => `- ${x}`) : ['—']),
  )

  // 10 Industry conventions
  if (p.industry) {
    const inf = F(lang, 'style', p.industry)
    h2(S.sections.industry)
    out.push(
      lead(
        styleName(F, lang, p.industry),
        section(inf, 'how') ?? styleById.get(p.industry)?.prompt,
      ),
      '',
    )
    const beyond = section(inf, 'beyond')
    if (beyond) out.push(beyond, '')
    out.push(S.industryLead)
  }

  // 11 Baseline
  h2(S.sections.baseline)
  const baseIds = [
    'decide',
    'color',
    'type',
    'composition',
    'imagery',
    'copy',
    'check',
    `medium-${p.format}`,
  ]
  const baseFrags = baseIds
    .map((id) => F(lang, 'base', id))
    .filter((x): x is Fragment => Boolean(x))
  out.push(
    `### ${S.must}`,
    '',
    ...baseFrags
      .map((f) => section(f, 'must'))
      .filter(Boolean)
      .map((x) => x as string),
    '',
  )
  out.push(
    `### ${S.defaults}`,
    '',
    S.defaultsLead,
    '',
    ...baseFrags
      .map((f) => section(f, 'defaults'))
      .filter(Boolean)
      .map((x) => x as string),
  )

  // 12 Bans
  h2(S.sections.bans)
  const banList = (l: PromptLang): string[] => {
    const tr = (item: { id: string; zh: string; en?: string; fr?: string }) =>
      !isLang(l)
        ? PROMPT_ONLY_RULES[l].bans[item.id]!
        : l === 'zh'
          ? item.zh
          : ((item as Record<string, string | undefined>)[l] ?? item.en ?? item.zh)
    const list: string[] = []
    for (const b of DATA.bans.hard) list.push(tr(b))
    for (const b of DATA.bans.base) {
      if (wonBack.has(b.id)) continue
      list.push(tr(b) + (COLOR_BANS.includes(b.id) ? ` ${STRINGS[l].colorBanNote}` : ''))
    }
    for (const c of DATA.bans.conditional) {
      if (
        c.id === 'asymmetry-first' &&
        (p.layout.primary === 'center' || SYMMETRIC.includes(p.style.primary ?? ''))
      )
        continue
      if (
        c.id === 'saturation-cap' &&
        (p.color.tone === 'vivid' || p.color.tone === 'neon' || t.intensity >= 1)
      )
        continue
      if (c.id === 'real-imagery') continue // stated as a rule in the imagery section
      if (c.id === 'svg-illustration') continue // handled with the quality gate above
      if (c.id === 'one-dominant-move' && DENSE_STYLES.includes(p.style.primary ?? '')) continue
      list.push(tr(c))
    }
    return list
  }
  const bans = banList(lang)
  out.push(...bans.map((b) => `- ${b}`), '')
  const excluded = !isLang(lang)
    ? PROMPT_ONLY_RULES[lang].excluded
    : (DATA.bans as unknown as { excludedI18n: Record<Lang, string[]> }).excludedI18n[lang]
  out.push(S.excluded, '', ...excluded.map((e) => `- ${e}`))

  // 13 Reference images
  const refs = p.picks
    .map((x) => x.split(':')[1] ?? '')
    .filter((id) => id.includes('--'))
    .filter((id, i, all) => all.indexOf(id) === i)
    .slice(0, 4)
    .map((id) => {
      const [sid, theme] = id.split('--') as [string, string]
      return {
        id,
        url: `${origin}/design/stimuli/img/${id}.webp`,
        caption: `${styleName(F, lang, sid)} (${theme})`,
      }
    })
  h2(S.sections.refs)
  out.push(
    ...(refs.length ? refs.map((r) => `- \`refs/${r.id}.webp\` ${r.url}: ${r.caption}`) : ['—']),
    '',
    S.refsLead,
  )

  // 14 Free items
  if (p.free.length) {
    h2(S.sections.free)
    out.push(S.freeLead(p.free.map(dimName).join(S.clauseJoin)))
  }

  // 15 User note
  h2(S.sections.note)
  out.push(p.note.trim() ? p.note : S.noNote)

  if (input.stackText) {
    h2(S.sections.stack)
    out.push(S.stackLead, '', input.stackText.trim())
  }

  const style =
    out
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim() + '\n'
  const compact =
    out
      .slice(0, compactEnd)
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/^# .*\n+/, '')
      .trim() + '\n'
  const css = tokensCss(p, palette, voice, scale, space, shape, motion)
  const files: Products = {
    'STYLE.md': style,
    'tokens.css': css,
    'tokens.json': tokensJson(p, palette, voice, scale, space, shape, motion),
    'DESIGN.md': designMd(
      p,
      palette,
      voice,
      scale,
      space,
      shape,
      styleName(input.fragments, SOURCE_LANG, p.style.primary),
      lang === 'en' ? direction : '',
      banList('en'),
    ),
    'profile.json': JSON.stringify(p, null, 2) + '\n',
  }
  return { files, compact, copyText: `${style}\n\`\`\`css\n${css}\`\`\`\n`, palette, refs }
}

// --- tokens ------------------------------------------------------------------------------------

type Voice = (typeof DATA.voices.voices)[number] | null

function roleVars(r: Roles): string[] {
  return [
    `--bd-ground: ${r.ground};`,
    `--bd-panel: ${r.panel};`,
    `--bd-ink: ${r.ink};`,
    `--bd-ink-2: ${r.ink2};`,
    `--bd-accent: ${r.accent};`,
    `--bd-accent-2: ${r.accent2};`,
  ]
}

function tokensCss(
  p: Profile,
  pal: Palette,
  voice: Voice,
  scale: ReturnType<typeof typeScale>,
  space: number[],
  shape: (typeof SHAPE_CSS)[string] | null,
  motion: (typeof MOTION_CSS)[string] | null,
): string {
  const [main, other] = p.color.mode === 'dark' ? [pal.dark, pal.light] : [pal.light, pal.dark]
  const otherMode = p.color.mode === 'dark' ? 'light' : 'dark'
  const semantic = (mode: 'light' | 'dark') =>
    Object.entries(pal.semantic).map(([k, v]) => `--bd-${k}: ${v[mode]};`)
  const limited =
    DATA.color.schemes.find((s) => s.id === p.color.scheme.primary)?.kind === 'limited'
  const filter = !limited
    ? 'none'
    : p.color.scheme.primary === 'bw'
      ? 'grayscale(1) contrast(1.1)'
      : 'url(#bd-ink-map)'
  const font = (role: 'display' | 'body') =>
    voice
      ? `"${voice.latin[role]}", "${voice.cjk[role].replace(/[（(].*$/, '').trim()}", ${genericOf(voice.latin[role])}`
      : FALLBACK_FONT[role]
  const lines = [
    '/* byeskills design tokens. Generated from profile.json; do not edit by hand. */',
    ':root {',
    ...roleVars(main).map((x) => '\t' + x),
    ...semantic(p.color.mode).map((x) => '\t' + x),
    ...pal.chart.categorical.map((c, i) => `\t--bd-chart-${i + 1}: ${c};`),
    ...pal.chart.sequential.map((c, i) => `\t--bd-seq-${i + 1}: ${c};`),
    ...pal.chart.diverging.map((c, i) => `\t--bd-div-${i + 1}: ${c};`),
    `\t--bd-font-display: ${font('display')};`,
    `\t--bd-font-body: ${font('body')};`,
    `\t--bd-font-mono: "${DATA.voices.mono.latin}", "${DATA.voices.mono.cjk}", monospace;`,
    `\t--bd-scale: ${scale.ratio};`,
    ...scale.steps.map(([n, px]) => `\t--bd-text-${n}: ${px}px;`),
    `\t--bd-space: ${space[1]! / 8};`,
    ...space.map((s, i) => `\t--bd-space-${i + 1}: ${s}px;`),
    `\t--bd-radius: ${shape?.radius ?? '6px'};`,
    `\t--bd-radius-control: ${shape?.control ?? '6px'};`,
    `\t--bd-border: ${shape && !shape.border.startsWith('none (') ? shape.border : 'none'};`,
    `\t--bd-shadow: ${shape?.shadow ?? 'none'};`,
    `\t--bd-surface: ${shape?.surface ?? 'none'};`,
    `\t--bd-motion-duration: ${motion?.duration ?? '200ms'};`,
    `\t--bd-motion-easing: ${motion?.easing ?? 'ease-out'};`,
    `\t--bd-image: none;`,
    `\t--bd-image-filter: ${filter};`,
    '}',
    '',
    `@media (prefers-color-scheme: ${otherMode}) {`,
    `\t:root:not([data-theme="${p.color.mode}"]) {`,
    ...roleVars(other).map((x) => '\t\t' + x),
    ...semantic(otherMode).map((x) => '\t\t' + x),
    '\t}',
    '}',
    '',
    `:root[data-theme="${otherMode}"] {`,
    ...roleVars(other).map((x) => '\t' + x),
    ...semantic(otherMode).map((x) => '\t' + x),
    '}',
    '',
    '@media (prefers-reduced-motion: reduce) {',
    '\t:root { --bd-motion-duration: 0.01ms; }',
    '}',
    '',
  ]
  return lines.join('\n')
}

function tokensJson(
  p: Profile,
  pal: Palette,
  voice: Voice,
  scale: ReturnType<typeof typeScale>,
  space: number[],
  shape: (typeof SHAPE_CSS)[string] | null,
  motion: (typeof MOTION_CSS)[string] | null,
): string {
  const color = (hex: string) => ({ $type: 'color', $value: hex })
  const set = (r: Roles) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, color(v)]))
  const dim = (px: number | string) => ({
    $type: 'dimension',
    $value: typeof px === 'number' ? `${px}px` : px,
  })
  const doc = {
    $description: `byeskills design tokens (default mode: ${p.color.mode})`,
    color: {
      light: set(pal.light),
      dark: set(pal.dark),
      semantic: Object.fromEntries(
        Object.entries(pal.semantic).map(([k, v]) => [
          k,
          { light: color(v.light), dark: color(v.dark) },
        ]),
      ),
      chart: {
        categorical: Object.fromEntries(
          pal.chart.categorical.map((c, i) => [String(i + 1), color(c)]),
        ),
        sequential: Object.fromEntries(
          pal.chart.sequential.map((c, i) => [String(i + 1), color(c)]),
        ),
        diverging: Object.fromEntries(pal.chart.diverging.map((c, i) => [String(i + 1), color(c)])),
      },
    },
    font: {
      display: {
        $type: 'fontFamily',
        $value: voice ? [voice.latin.display, voice.cjk.display] : ['serif'],
      },
      body: {
        $type: 'fontFamily',
        $value: voice ? [voice.latin.body, voice.cjk.body] : ['sans-serif'],
      },
      mono: { $type: 'fontFamily', $value: [DATA.voices.mono.latin, DATA.voices.mono.cjk] },
    },
    text: Object.fromEntries(scale.steps.map(([n, px]) => [n, dim(px)])),
    space: Object.fromEntries(space.map((s, i) => [String(i + 1), dim(s)])),
    radius: { default: dim(shape?.radius ?? '6px'), control: dim(shape?.control ?? '6px') },
    shadow: { default: { $type: 'shadow', $value: shape?.shadow ?? 'none' } },
    motion: {
      duration: { $type: 'duration', $value: motion?.duration ?? '200ms' },
      easing: { $type: 'cubicBezier', $value: motion?.easing ?? 'ease-out' },
    },
  }
  return JSON.stringify(doc, null, 2) + '\n'
}

function designMd(
  p: Profile,
  pal: Palette,
  voice: Voice,
  scale: ReturnType<typeof typeScale>,
  space: number[],
  shape: (typeof SHAPE_CSS)[string] | null,
  styleName: string,
  direction: string,
  bans: string[],
): string {
  const L = p.color.mode === 'dark' ? pal.dark : pal.light
  const q = (s: string) => JSON.stringify(s)
  return [
    '---',
    `name: ${q(styleName || 'byeskills design profile')}`,
    `description: ${q(direction || 'Design profile from the byeskills visual taste test')}`,
    'colors:',
    `  primary: ${q(L.accent)}`,
    `  secondary: ${q(L.accent2)}`,
    `  ground: ${q(L.ground)}`,
    `  panel: ${q(L.panel)}`,
    `  text: ${q(L.ink)}`,
    `  text-secondary: ${q(L.ink2)}`,
    'typography:',
    '  display:',
    `    fontFamily: ${q(voice ? `${voice.latin.display}, ${genericOf(voice.latin.display)}` : FALLBACK_FONT.display)}`,
    `    fontSize: ${q(`${scale.steps[6]![1]}px`)}`,
    '    lineHeight: 1.05',
    '  body:',
    `    fontFamily: ${q(voice ? `${voice.latin.body}, ${genericOf(voice.latin.body)}` : FALLBACK_FONT.body)}`,
    '    fontSize: "16px"',
    '    lineHeight: 1.55',
    'rounded:',
    `  md: ${q(shape?.radius ?? '6px')}`,
    `  control: ${q(shape?.control ?? '6px')}`,
    'spacing:',
    `  sm: "${space[1]}px"`,
    `  md: "${space[3]}px"`,
    `  lg: "${space[5]}px"`,
    'components:',
    '  button-primary:',
    '    backgroundColor: "{colors.primary}"',
    '    textColor: "{colors.ground}"',
    '    rounded: "{rounded.control}"',
    `    padding: "${space[1]}px ${space[3]}px"`,
    '  card:',
    '    backgroundColor: "{colors.panel}"',
    '    textColor: "{colors.text}"',
    '    rounded: "{rounded.md}"',
    `    padding: "${space[3]}px"`,
    '---',
    '',
    `# Design System: ${styleName || 'byeskills profile'}`,
    '',
    '## Overview',
    '',
    `**Creative North Star: "${styleName || 'the chosen style'}"**`,
    '',
    ...(direction ? [direction, ''] : []),
    'This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.',
    '',
    '## Colors',
    '',
    `- **Primary** (${L.accent}): main accent.`,
    `- **Secondary** (${L.accent2}): second accent.`,
    `- **Ground** (${L.ground}) and **Panel** (${L.panel}): surfaces. **Text** (${L.ink}), **Secondary text** (${L.ink2}).`,
    `- Dark mode: ground ${pal.dark.ground}, text ${pal.dark.ink}, primary ${pal.dark.accent}.`,
    '',
    '## Typography',
    '',
    `**Display Font:** ${voice?.latin.display ?? 'see STYLE.md'}`,
    `**Body Font:** ${voice?.latin.body ?? 'see STYLE.md'}`,
    `**Label/Mono Font:** ${DATA.voices.mono.latin}`,
    '',
    `Scale ratio ${scale.ratio}: ${scale.steps.map(([n, px]) => `${n} ${px}px`).join(', ')}.`,
    '',
    '## Layout',
    '',
    `Layout ${p.layout.primary ?? 'free'}, density ${p.layout.density}. Dials: variance ${p.dials.variance}, density ${p.dials.density}, energy ${p.dials.energy}. Spacing ${space.join(', ')} px.`,
    '',
    '## Elevation & Depth',
    '',
    shape?.shadow && shape.shadow !== 'none'
      ? `Shadow: \`${shape.shadow}\`.`
      : 'No shadows; depth comes from tone and borders.',
    '',
    '## Shapes',
    '',
    `Radius ${shape?.radius ?? '6px'} (controls ${shape?.control ?? '6px'}); border ${shape?.border ?? 'none'}.`,
    '',
    '## Components',
    '',
    '### Buttons',
    `- **Primary:** primary background, ground-coloured text, radius ${shape?.control ?? '6px'}.`,
    '',
    '### Cards / Containers',
    `- **Background:** panel. **Corner Style:** ${shape?.radius ?? '6px'}.`,
    '',
    "## Do's and Don'ts",
    '',
    '### Do:',
    '- **Do** keep the chosen style, palette and type exactly as specified in STYLE.md.',
    '',
    "### Don't:",
    ...bans.slice(0, 12).map((b) => `- **Don't** ${b.charAt(0).toLowerCase()}${b.slice(1)}.`),
    '',
  ].join('\n')
}
