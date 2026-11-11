// SPDX-License-Identifier: Apache-2.0
/**
 * A style's DESIGN.md (docs/spec/stylepick.md 8.1, DESIGN.md): the design-system file a project
 * keeps at its root for AI coding agents and people. Worded as a specification and derived from
 * the style's prompt data by rules: colour, type, space, shape and depth tokens, components with
 * their states, layout and breakpoints, pictures, other materials and what never to do.
 */
import { contrast, luminance } from '../core/color'
import {
  examplesSection,
  fontLines,
  guideSection,
  type PromptDesign,
  type PromptExample,
  type PromptFontOptions,
  type PromptGuide,
  type PromptStrings,
  type StylePromptData,
} from './style-prompt'

type Scheme = 'light' | 'dark'
type ColourToken = keyof PromptStrings['designmd']['tokens']

/** each colour token and the palette role it takes its colour from */
const TOKEN_ROLE: [ColourToken, string][] = [
  ['bg', 'ground'],
  ['surface', 'surface'],
  ['text', 'text'],
  ['text-muted', 'muted'],
  ['primary', 'primary'],
  ['secondary', 'accent'],
  ['accent', 'accent2'],
  ['border', 'line'],
]
const ROLE_TOKEN: Record<string, ColourToken> = Object.fromEntries(
  TOKEN_ROLE.map(([token, role]) => [role, token]),
)
/** the text pairs checked against AA, foreground first */
const PAIRS: [ColourToken, ColourToken][] = [
  ['text', 'bg'],
  ['text', 'surface'],
  ['text-muted', 'bg'],
  ['text-muted', 'surface'],
  ['primary', 'bg'],
  ['secondary', 'bg'],
  ['accent', 'bg'],
  ['on-primary', 'primary'],
]
const AA = 4.5
/** the type scale's ratio per density (dense 1.2, medium 1.25, airy 1.333) */
const RATIO: Record<PromptDesign['density'], number> = { dense: 1.2, medium: 1.25, sparse: 1.333 }
/** each level's step on the scale from a 16 px body */
const LEVELS = [
  ['display', 5],
  ['h1', 4],
  ['h2', 3],
  ['h3', 2],
  ['h4', 1],
  ['body', 0],
  ['small', -1],
  ['caption', -2],
] as const
const SPACE = [4, 8, 12, 16, 24, 32, 48, 64, 96]
const WHITE = '#FFFFFF'
const FALLBACK: PromptDesign = {
  density: 'medium',
  weights: { heading: 700, body: 400 },
  shape: { radius: 0 },
}

const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (all, key: string) => (key in values ? String(values[key]) : all))
const px = (n: number) => (n === 0 ? '0' : `${n}px`)
const rem = (n: number) => `${+(n / 16).toFixed(3)} rem`
/** a contrast ratio, rounded down so a pair shown at 4.5 really reaches it */
const ratioText = (r: number) => (Math.floor(r * 10) / 10).toFixed(1)
const code = (css: string) => `\`${css}\``
const cssBlock = (lines: string[]) => ['```css', ...lines, '```']

/** a palette role as a CSS colour: its token, mixed with transparency below full alpha */
function roleColour(role: string, alpha = 1): string {
  const token = `var(--color-${ROLE_TOKEN[role] ?? 'text'})`
  return alpha >= 1
    ? token
    : `color-mix(in srgb, ${token} ${Math.round(alpha * 100)}%, transparent)`
}

/** the scheme's colour tokens, with on-primary: white or the dark text, whichever reaches 4.5:1 */
function schemeColours(d: StylePromptData, scheme: Scheme): Record<ColourToken, string> {
  const set = d.palette[scheme]
  const out = Object.fromEntries(
    TOKEN_ROLE.map(([token, role]) => [token, set[role] ?? set.text!]),
  ) as Record<ColourToken, string>
  const darkText = [d.palette.light.text!, d.palette.dark.ground!].reduce((a, b) =>
    luminance(b) < luminance(a) ? b : a,
  )
  const primary = out.primary
  const white = contrast(WHITE, primary)
  const dark = contrast(darkText, primary)
  out['on-primary'] = white >= AA || white >= dark ? WHITE : darkText
  return out
}

/** The DESIGN.md of one style in one language. */
export function composeDesignMd(
  d: StylePromptData,
  s: PromptStrings,
  o: { fonts?: PromptFontOptions; examples?: readonly PromptExample[]; guide?: PromptGuide },
): string {
  const t = s.designmd
  const { colon, stop, space, open, close } = s.punct
  const g = d.design ?? FALLBACK
  const out: string[] = []
  const section = (title: string, ...lines: string[]) => out.push(`## ${title}`, '', ...lines, '')
  const bold = (label: string, value: string) => `- **${label}**${colon}${value}`
  const end = (text: string) => (/[.!?。！？]$/.test(text) ? text : text + stop)

  // 1. title, the look and the copy voice
  out.push(
    `# ${fill(t.title, { name: d.name })}`,
    '',
    [t.intro, d.summary, d.look, d.voice && end(`${s.voiceLabel}${colon}${d.voice}`)]
      .filter(Boolean)
      .join(space),
    '',
  )

  // 2. colour tokens, each scheme, its CSS and its AA pairs
  const other: Scheme = d.lead === 'dark' ? 'light' : 'dark'
  const schemes: Scheme[] = d.only ? [d.lead] : [d.lead, other]
  const colours = Object.fromEntries(schemes.map((sc) => [sc, schemeColours(d, sc)])) as Record<
    Scheme,
    Record<ColourToken, string>
  >
  const tokens = Object.keys(t.tokens) as ColourToken[]
  const schemeName = (sc: Scheme) => (sc === 'light' ? t.lightScheme : t.darkScheme)
  const pass: string[] = []
  const fail: string[] = []
  for (const sc of schemes) {
    const c = colours[sc]
    const pairText = (fg: ColourToken, bg: ColourToken, r: number) => ({
      fg: `${code(`--color-${fg}`)}${open}${c[fg]}${close}`,
      bg: `${code(`--color-${bg}`)}${open}${c[bg]}${close}`,
      ratio: ratioText(r),
    })
    const ok: string[] = []
    for (const [fg, bg] of PAIRS) {
      const r = contrast(c[fg], c[bg])
      if (r >= AA) ok.push(`- ${fill(t.pair, pairText(fg, bg, r))}`)
      else fail.push(`- ${fill(t.failing, pairText(fg, bg, r))}`)
    }
    if (ok.length)
      pass.push(...(pass.length ? [''] : []), `${schemeName(sc)}${colon.trimEnd()}`, ...ok)
  }
  const colourCss = (c: Record<ColourToken, string>, indent: string) =>
    tokens.map((tk) => `${indent}--color-${tk}: ${c[tk]};`)
  section(
    t.colours,
    ...schemes.flatMap((sc) => [
      `### ${schemeName(sc)}`,
      '',
      ...tokens.map((tk) => `- ${code(`--color-${tk}`)} ${colours[sc][tk]}${colon}${t.tokens[tk]}`),
      '',
    ]),
    ...(d.only ? [t.oneScheme, ''] : []),
    t.css,
    '',
    ...cssBlock([
      ':root {',
      ...colourCss(colours[d.lead], '  '),
      '}',
      ...(d.only
        ? []
        : [
            `@media (prefers-color-scheme: ${other}) {`,
            '  :root {',
            ...colourCss(colours[other], '    '),
            '  }',
            '}',
          ]),
    ]),
    '',
    t.pass,
    '',
    ...pass,
  )

  // 3. typography: families, fonts, the scale from the density's ratio, weights, line heights
  const ratio = RATIO[g.density]
  const size = (step: number) => Math.round(16 * ratio ** step)
  const sizes = Object.fromEntries(LEVELS.map(([level, step]) => [level, size(step)])) as Record<
    (typeof LEVELS)[number][0],
    number
  >
  const fonts = fontLines(d, s, o.fonts ?? { source: 'gladoffice' })
  const families = (d.fonts.faces ?? []).filter((f) => f.roles.some((r) => !r.includes('-')))
  const familyOf = (role: string) => families.find((f) => f.roles.includes(role as 'heading'))
  const stack = (role: string) => {
    const f = familyOf(role)
    return f ? `'${f.family}', ${f.generic}` : 'sans-serif'
  }
  const leading = {
    heading: { dense: 1.1, medium: 1.15, sparse: 1.2 }[g.density],
    body: { dense: 1.5, medium: 1.55, sparse: 1.6 }[g.density],
    cjk: 1.7,
  }
  const strong = g.weights.bold ?? g.weights.body
  section(
    t.typography,
    t.families,
    bold(s.heading, d.fonts.heading),
    bold(s.body, d.fonts.body),
    ...(d.fonts.accent ? [bold(s.accentFace, d.fonts.accent)] : []),
    '',
    ...(fonts.lines.length ? [`### ${fonts.title}`, '', ...fonts.lines, ''] : []),
    fill(t.scale, { ratio }),
    '',
    t.scaleHead,
    '| --- | --- | --- | --- |',
    ...LEVELS.map(
      ([level]) =>
        `| ${t.levels[level]} | ${sizes[level]} px | ${rem(sizes[level])} | ${code(`--text-${level}`)} |`,
    ),
    '',
    fill(t.weights, { heading: g.weights.heading, body: g.weights.body, bold: strong }),
    ...(g.weights.accent ? [fill(t.accentWeight, { accent: g.weights.accent })] : []),
    fill(t.leading, leading),
    '',
    ...cssBlock([
      ':root {',
      `  --font-heading: ${stack('heading')};`,
      `  --font-body: ${stack('body')};`,
      ...(d.fonts.accent ? [`  --font-accent: ${stack('accent')};`] : []),
      ...LEVELS.map(([level]) => `  --text-${level}: ${sizes[level]}px;`),
      `  --weight-heading: ${g.weights.heading};`,
      `  --weight-body: ${g.weights.body};`,
      `  --weight-bold: ${strong};`,
      `  --leading-heading: ${leading.heading};`,
      `  --leading-body: ${leading.body};`,
      `  --leading-cjk: ${leading.cjk};`,
      '}',
    ]),
  )

  // 4. space, shape and depth from the style's shape and lines
  const shape = g.shape
  const dense = g.density === 'dense'
  const md =
    shape.radius === 0
      ? 0
      : shape.pill || shape.radius >= 0.5
        ? 20
        : Math.min(32, Math.max(1, Math.round(shape.radius * 160)))
  const radii = {
    sm: px(md && Math.max(1, Math.round(md / 2))),
    md: px(md),
    lg: px(md && Math.min(48, Math.round(md * 1.5))),
    full: md ? '9999px' : '0',
  }
  const border = shape.outline
    ? `${Math.max(1, Math.round(shape.outline.width))}px ${shape.outline.style ?? 'solid'} ${roleColour(shape.outline.role, shape.outline.alpha)}`
    : 'none'
  const sh = shape.shadow
  const shadow = (k: number) =>
    sh
      ? `${sh.inner ? 'inset ' : ''}${[sh.x, sh.y, sh.blur].map((n) => px(Math.round(n * k))).join(' ')} ${roleColour(sh.role, sh.alpha)}`
      : shape.glow
        ? `0 0 ${px(Math.round(shape.glow.size * k))} ${roleColour(shape.glow.role)}`
        : 'none'
  // a hard shadow grows by half for dialogs, a soft one doubles
  const shadows = [shadow(1), shadow(sh && sh.blur === 0 ? 1.5 : 2)]
  const lines = d.lines
  const ruleWidth = lines.compound
    ? Math.max(3, Math.round(lines.px))
    : Math.max(1, Math.round(lines.px))
  const rule = `${ruleWidth}px ${lines.compound ? 'double' : (lines.dash ?? 'solid')} var(--color-border)`
  section(
    t.space,
    fill(t.spacing, { base: dense ? 4 : 8 }),
    '',
    ...cssBlock([
      ':root {',
      ...SPACE.map((n, i) => `  --space-${i + 1}: ${n}px;`),
      `  --radius-sm: ${radii.sm};`,
      `  --radius-md: ${radii.md};`,
      `  --radius-lg: ${radii.lg};`,
      `  --radius-full: ${radii.full};`,
      `  --border: ${border};`,
      `  --rule: ${rule};`,
      `  --shadow-1: ${shadows[0]};`,
      `  --shadow-2: ${shadows[1]};`,
      '}',
    ]),
    '',
    `- ${fill(t.corners, radii)}`,
    ...(shape.pill ? [`- ${t.pillCorners}`] : []),
    `- ${border === 'none' ? t.noBorder : fill(t.border, { border: code(border) })}`,
    `- ${shadows[0] === 'none' ? t.noShadow : fill(t.shadows, { one: code('var(--shadow-1)'), two: code('var(--shadow-2)') })}`,
    `- ${fill(t.rules, { name: lines.name, detail: s.lineDetail(lines) })}`,
    `- ${shape.glass ? t.glass : t.surface}`,
    ...(g.texture ? [`- ${fill(t.texture, { texture: g.texture })}`] : []),
  )

  // 5. components from the tokens, with their shared states
  const all = schemes.map((sc) => colours[sc])
  const passes = (fg: ColourToken, bg: ColourToken, min = AA) =>
    all.every((c) => contrast(c[fg], c[bg]) >= min)
  const linkColour = passes('primary', 'bg') ? 'var(--color-primary)' : 'var(--color-text)'
  const ring = passes('primary', 'bg', 3) ? 'var(--color-primary)' : 'var(--color-text)'
  const control = shape.pill ? 'var(--radius-full)' : 'var(--radius-md)'
  const pad = dense ? 'var(--space-2) var(--space-3)' : 'var(--space-3) var(--space-5)'
  const edge = border === 'none' ? 'none' : 'var(--border)'
  const field = border === 'none' ? '1px solid var(--color-border)' : 'var(--border)'
  const hard = sh && sh.blur === 0 && !sh.inner
  const p = t.parts
  section(
    t.components,
    t.componentsIntro,
    '',
    `- ${fill(t.states.hover, { hover: code('background: color-mix(in srgb, <fill> 88%, var(--color-text))') })}`,
    `- ${fill(t.states.active, {
      active: code(
        hard
          ? `transform: translate(${sh.x}px, ${sh.y}px); box-shadow: none`
          : 'background: color-mix(in srgb, <fill> 76%, var(--color-text))',
      ),
    })}`,
    `- ${fill(t.states.focus, { focus: code(`outline: 2px solid ${ring}; outline-offset: 2px`) })}`,
    `- ${fill(t.states.disabled, { disabled: code('opacity: 0.4; cursor: not-allowed') })}`,
    `- ${fill(t.states.selected, { selected: code('background: var(--color-primary); color: var(--color-on-primary)') })}`,
    '',
    bold(
      p.primary,
      code(
        `background: var(--color-primary); color: var(--color-on-primary); border: ${edge}; border-radius: ${control}; padding: ${pad}; font-weight: var(--weight-bold); box-shadow: var(--shadow-1)`,
      ),
    ),
    bold(
      p.secondary,
      code(
        `background: var(--color-surface); color: var(--color-text); border: ${field}; border-radius: ${control}; padding: ${pad}`,
      ),
    ),
    bold(
      p.ghost,
      code(
        `background: transparent; color: ${linkColour}; border: none; border-radius: ${control}; padding: ${pad}`,
      ),
    ),
    bold(
      p.input,
      code(
        `background: var(--color-surface); color: var(--color-text); border: ${field}; border-radius: ${shape.pill ? 'var(--radius-full)' : 'var(--radius-sm)'}; padding: var(--space-2) var(--space-3); font: var(--text-body)/${leading.body} var(--font-body)`,
      ),
    ),
    bold(
      p.card,
      code(
        `background: var(--color-surface); border: ${edge}; border-radius: var(--radius-lg); box-shadow: var(--shadow-1); padding: ${dense ? 'var(--space-4)' : g.density === 'sparse' ? 'var(--space-6)' : 'var(--space-5)'}${shape.glass ? '; backdrop-filter: blur(16px)' : ''}`,
      ),
    ),
    bold(
      p.nav,
      code(
        `height: ${dense ? 56 : 64}px; background: var(--color-bg); color: var(--color-text); border-bottom: var(--rule); padding: 0 var(--space-5)`,
      ),
    ),
    bold(
      p.chip,
      code(
        `background: color-mix(in srgb, var(--color-primary) 12%, var(--color-surface)); color: var(--color-text); border-radius: ${md ? 'var(--radius-full)' : '0'}; padding: var(--space-1) var(--space-3); font-size: var(--text-small)`,
      ),
    ),
    bold(
      p.link,
      code(`color: ${linkColour}; text-decoration: underline; text-underline-offset: 0.2em`),
    ),
    bold(
      p.table,
      code(
        'border-collapse: collapse; th { font-size: var(--text-small); font-weight: var(--weight-bold); color: var(--color-text-muted); text-align: start } td { padding: var(--space-2) var(--space-3); border-bottom: var(--rule); font-variant-numeric: tabular-nums }',
      ),
    ),
    bold(
      p.dialog,
      code(
        'background: var(--color-surface); border: var(--border); border-radius: var(--radius-lg); box-shadow: var(--shadow-2); padding: var(--space-6); max-width: 560px; ::backdrop { background: color-mix(in srgb, var(--color-text) 40%, transparent) }',
      ),
    ),
    bold(
      p.icons,
      `${d.icons.name}${open}${d.icons.library}, ${d.icons.weight}${close}${space}${code('width: 20px; height: 20px; color: currentColor')}`,
    ),
  )

  // 6. layout: the style's layouts as page patterns, the grid and the breakpoints
  const max = dense ? 1040 : 1200
  section(
    t.layout,
    t.patterns,
    ...d.layouts.map((l) => `- **${l.name}${stop}**${space}${l.how}`),
    '',
    fill(t.grid, { gutter: dense ? 16 : 24, max }),
    '',
    t.breakpoints,
    `- ${fill(t.steps.small, { margin: dense ? 16 : 24 })}`,
    `- ${t.steps.medium}`,
    `- ${t.steps.large}`,
    `- ${fill(t.steps.wide, { max })}`,
  )

  // 7. pictures, as today's prompt words them
  section(
    t.pictures,
    `- ${fill(t.photos, { photos: d.photos })}`,
    `- ${fill(t.frames, { name: d.shapes.name, detail: s.shapeDetail(d.shapes) })}`,
    '',
    t.pattern,
    '',
    code(d.image),
  )

  // 8. other materials share the system
  const docBody = { dense: 10.5, medium: 11, sparse: 12 }[g.density]
  const pt = (step: number) => Math.round(docBody * ratio ** step * 2) / 2
  section(
    t.materials,
    `- ${fill(t.slides, { title: sizes.h1 * 2 })}`,
    `- ${fill(t.documents, { body: docBody, h4: pt(1), h3: pt(2), h2: pt(3), h1: pt(4) })}`,
    `- ${fill(t.posters, { display: sizes.display * 2 })}`,
  )

  // 9. never: the style's avoid list and the pairs below AA
  section(t.never, ...(d.avoid ? [`- ${d.avoid}`] : []), ...fail, `- ${t.tokensOnly}`)

  if (s.answerIn) out.push(s.answerIn, '')
  const links = examplesSection(s, o.examples ?? [])
  const guide = o.guide ? guideSection(o.guide) : ''
  return [out.join('\n').trim() + '\n', links, guide].filter(Boolean).join('\n')
}
