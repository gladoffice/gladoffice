// SPDX-License-Identifier: Apache-2.0
/**
 * A style's DESIGN.md (docs/spec/stylepick.md 8.1, DESIGN.md): the design-system file a project
 * keeps at its root for AI coding agents and people. Worded as a specification and derived from
 * the style's prompt data by rules: colour, type, space, shape and depth tokens, components with
 * their states, layout and breakpoints, pictures, other materials and what never to do.
 */
import { contrast } from '../core/color'
import {
  AA,
  colourCss,
  designTokens,
  factsOf,
  LEVELS,
  px,
  shapeCss,
  typeCss,
  type ColourToken,
  type Scheme,
} from '../tokens/tokens'
import {
  examplesSection,
  fontLines,
  guideSection,
  type PromptExample,
  type PromptFontOptions,
  type PromptGuide,
  type PromptStrings,
  type StylePromptData,
} from './style-prompt'
import { checkSection, LARGE_TEXT, PAIRS, ratioText, shareText, typeLines } from './style-fields'

/** the palette role each colour token shows the share of */
const TOKEN_ROLE: Partial<Record<ColourToken, string>> = {
  bg: 'ground',
  surface: 'surface',
  text: 'text',
  'text-muted': 'muted',
  primary: 'primary',
  secondary: 'accent',
  accent: 'accent2',
  border: 'line',
}

const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (all, key: string) => (key in values ? String(values[key]) : all))
const rem = (n: number) => `${+(n / 16).toFixed(3)} rem`
const code = (css: string) => `\`${css}\``
const cssBlock = (lines: string[]) => ['```css', ...lines, '```']
const indent = (lines: string[], pad: string) => lines.map((l) => pad + l)

/** The DESIGN.md of one style in one language. */
export function composeDesignMd(
  d: StylePromptData,
  s: PromptStrings,
  o: { fonts?: PromptFontOptions; examples?: readonly PromptExample[]; guide?: PromptGuide },
): string {
  const t = s.designmd
  const { colon, stop, space, open, close } = s.punct
  const g = factsOf(d)
  const k = designTokens(d)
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
  const schemes = k.schemes
  const other = schemes[1]
  const colours = k.colour as Record<Scheme, Record<ColourToken, string>>
  // the strings name exactly the colour tokens: a type error either way otherwise
  const tokens: ColourToken[] = Object.keys(
    t.tokens satisfies Record<ColourToken, string>,
  ) as (keyof typeof t.tokens)[]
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
      // a pair from 3:1 is the final check's, for large text only; never forbid it outright
      else if (!(s.check && r >= LARGE_TEXT)) fail.push(`- ${fill(t.failing, pairText(fg, bg, r))}`)
    }
    if (ok.length)
      pass.push(...(pass.length ? [''] : []), `${schemeName(sc)}${colon.trimEnd()}`, ...ok)
  }
  section(
    t.colours,
    ...schemes.flatMap((sc) => [
      `### ${schemeName(sc)}`,
      '',
      ...tokens.map((tk) => {
        const share = s.check && TOKEN_ROLE[tk] ? shareText(d, TOKEN_ROLE[tk], s.check) : ''
        return `- ${code(`--color-${tk}`)} ${colours[sc][tk]}${colon}${t.tokens[tk]}${share && `${open}${share}${close}`}`
      }),
      '',
    ]),
    ...(d.only ? [t.oneScheme, ''] : []),
    t.css,
    '',
    ...cssBlock([
      ':root {',
      ...indent(colourCss(colours[d.lead], tokens), '  '),
      '}',
      ...(!other
        ? []
        : [
            `@media (prefers-color-scheme: ${other}) {`,
            '  :root {',
            ...indent(colourCss(colours[other], tokens), '    '),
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
  const ratio = k.ratio
  const sizes = k.text
  const fonts = fontLines(d, s, o.fonts ?? { source: 'gladoffice' })
  const leading = k.leading
  const strong = k.weight.bold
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
    ...(s.check && d.type ? ['', ...typeLines(d, s.check).slice(1)] : []),
    '',
    ...cssBlock([':root {', ...indent(typeCss(k), '  '), '}']),
  )

  // 4. space, shape and depth from the style's shape and lines
  const shape = g.shape
  const dense = g.density === 'dense'
  const md = k.radius.md
  const radii = {
    sm: px(k.radius.sm),
    md: px(k.radius.md),
    lg: px(k.radius.lg),
    full: px(k.radius.full),
  }
  const border = k.border
  const sh = shape.shadow
  const shadows = k.shadow
  const lines = d.lines
  section(
    t.space,
    fill(t.spacing, { base: dense ? 4 : 8 }),
    '',
    ...cssBlock([':root {', ...indent(shapeCss(k), '  '), '}']),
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
  // a role the shape gives its own corner takes its token (4.2, Per-element radius)
  const own = (role: keyof typeof k.radii, otherwise: string) =>
    k.radii[role] !== undefined ? `var(--radius-${role})` : otherwise
  const control = own('button', shape.pill ? 'var(--radius-full)' : 'var(--radius-md)')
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
        `background: var(--color-surface); color: var(--color-text); border: ${field}; border-radius: ${own('input', shape.pill ? 'var(--radius-full)' : 'var(--radius-sm)')}; padding: var(--space-2) var(--space-3); font: var(--text-body)/${leading.body} var(--font-body)`,
      ),
    ),
    bold(
      p.card,
      code(
        `background: var(--color-surface); border: ${edge}; border-radius: ${own('card', 'var(--radius-lg)')}; box-shadow: var(--shadow-1); padding: ${dense ? 'var(--space-4)' : g.density === 'sparse' ? 'var(--space-6)' : 'var(--space-5)'}${shape.glass ? '; backdrop-filter: blur(16px)' : ''}`,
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
        `background: color-mix(in srgb, var(--color-primary) 12%, var(--color-surface)); color: var(--color-text); border-radius: ${own('badge', md ? 'var(--radius-full)' : '0')}; padding: var(--space-1) var(--space-3); font-size: var(--text-small)`,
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

  // 10. the final check (8.1, Final check)
  if (s.check)
    out.push(
      ...checkSection(d, s, s.check, {
        schemes,
        names: { light: t.lightScheme, dark: t.darkScheme },
        // a design guide ends with its own render-and-review request (styles-site.md, Prompt)
        preview: !o.guide,
        scripts: o.fonts?.scripts ?? [],
      }),
    )

  if (s.answerIn) out.push(s.answerIn, '')
  const links = examplesSection(s, o.examples ?? [])
  const guide = o.guide ? guideSection(o.guide) : ''
  return [out.join('\n').trim() + '\n', links, guide].filter(Boolean).join('\n')
}
