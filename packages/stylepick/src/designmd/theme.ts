// SPDX-License-Identifier: Apache-2.0
/**
 * A DESIGN.md theme as GladOffice values (docs/spec/stylepick.md 8.1, Importing a DESIGN.md
 * as a theme): a colour option, a fonts option, shape values over the document's own, and a
 * document theme for Docs.
 */
import { contrast, ensureContrast, luminance } from '../core/color'
import { fnv1a } from '../hash'
import { mix, rolesFromPalette, type ColourSet, type ColourValues } from '../items/colour'
import type { FontValues, ItemOption, ShapeValues } from '../items/types'
import type { DesignMdColours, DesignMdTheme } from './parse'

const AA = 4.5
const NAME = { en: 'From DESIGN.md' }

/** the option id of imported values: `designmd:` and a hash of them */
export const optionId = (values: unknown): string =>
  `designmd:${fnv1a(JSON.stringify(values)).toString(16).padStart(8, '0')}`

/** a side's five base colours, missing ones made from the others */
function base(c: Partial<DesignMdColours>) {
  const ground =
    c.bg ?? (c.text && luminance(c.text) < 0.179 ? '#FFFFFF' : c.text ? '#111111' : '#FFFFFF')
  const text = c.text ?? (luminance(ground) < 0.179 ? '#F5F5F5' : '#1A1A1A')
  const primary = c.primary ?? c.accent ?? c.secondary ?? text
  return {
    ground,
    panel: c.surface ?? mix(ground, text, 0.06),
    text,
    primary,
    secondary: c.secondary ?? c.accent ?? mix(primary, ground, 0.4),
  }
}

/** the file's own roles over a derived set */
function overlay(derived: ColourSet, c: Partial<DesignMdColours>): ColourSet {
  return {
    ground: c.bg ?? derived.ground,
    surface: c.surface ?? derived.surface,
    text: c.text ?? derived.text,
    muted: c.textMuted ?? derived.muted,
    primary: c.primary ?? derived.primary,
    accent: c.secondary ?? derived.accent,
    accent2: c.accent ?? derived.accent2,
    line: c.border ?? derived.line,
  }
}

/** text moved to 4.5:1 on its ground when the file's pair fails; whether it was */
function readable(set: ColourSet): [ColourSet, boolean] {
  if (contrast(set.text, set.ground) >= AA) return [set, false]
  return [{ ...set, text: ensureContrast(set.text, set.ground, AA) }, true]
}

export interface ColourResult extends ItemOption<ColourValues> {
  /** the text colour was moved to reach 4.5:1 */
  contrastFixed: boolean
}

/**
 * The colour option of a theme: the engine's roles from the file's (bg → ground, surface,
 * text, muted text, primary, secondary → accent, accent → accent2, border → line), a missing
 * role derived from the others, a missing light side derived as the engine derives a palette's,
 * a missing dark side likewise; a file with only a dark side uses it for both.
 */
export function colourOption(theme: DesignMdTheme): ColourResult {
  const lead = theme.light ?? theme.dark!
  const derived = rolesFromPalette(base(lead), 'analogous')
  const lightSet = theme.light ? overlay(derived.light, theme.light) : undefined
  const darkSet = theme.dark
    ? overlay(
        theme.light ? rolesFromPalette(base(theme.dark), 'analogous').light : derived.light,
        theme.dark,
      )
    : undefined
  const [light, fixedLight] = readable(lightSet ?? darkSet!)
  const [dark, fixedDark] = readable(darkSet ?? (theme.light ? derived.dark : light))
  const values: ColourValues = { light, dark }
  return {
    id: optionId(values),
    name: NAME,
    suits: {},
    values,
    contrastFixed: fixedLight || fixedDark,
  }
}

/** the faces of other scripts when the document records no fonts option */
const SCRIPTS: FontValues['scripts'] = {
  'zh-Hans': {
    heading: { family: 'Noto Sans SC', weight: 700 },
    body: { family: 'Noto Sans SC', weight: 400 },
  },
  'zh-Hant': {
    heading: { family: 'Noto Sans TC', weight: 700 },
    body: { family: 'Noto Sans TC', weight: 400 },
  },
  ja: {
    heading: { family: 'M PLUS 1', weight: 700 },
    body: { family: 'Zen Kaku Gothic New', weight: 400 },
  },
  ko: { heading: { family: 'Gothic A1', weight: 700 }, body: { family: 'Gothic A1', weight: 400 } },
  arabic: { heading: { family: 'Cairo', weight: 700 }, body: { family: 'Vazirmatn', weight: 400 } },
  hebrew: { heading: { family: 'Rubik', weight: 700 }, body: { family: 'Assistant', weight: 400 } },
  devanagari: {
    heading: { family: 'Poppins', weight: 700 },
    body: { family: 'Mukta', weight: 400 },
  },
  thai: { heading: { family: 'Prompt', weight: 700 }, body: { family: 'Krub', weight: 400 } },
  cyrillic: {
    heading: { family: 'Montserrat', weight: 700 },
    body: { family: 'Nunito Sans', weight: 400 },
  },
  greek: {
    heading: { family: 'Manrope', weight: 700 },
    body: { family: 'Source Sans 3', weight: 400 },
  },
}

export interface FontResult {
  /** undefined when neither family is served and nothing changes */
  option?: ItemOption<FontValues>
  /** families the file names that we do not serve, with the family kept instead */
  missing: { family: string; kept: string }[]
}

/**
 * The fonts option of a theme. `has(family)` is the served family of that name (case and
 * spacing ignored), else undefined. A family we do not serve keeps `current`'s family for
 * that role (the document's recorded fonts option, else its own fonts) and is named.
 */
export function fontOption(
  theme: DesignMdTheme,
  has: (family: string) => string | undefined,
  current: { heading?: string; body?: string; values?: FontValues } = {},
): FontResult {
  const missing: FontResult['missing'] = []
  const pick = (role: 'heading' | 'body', weight: number) => {
    const kept = current.values?.[role].family ?? current[role]
    const named = theme.fonts[role]
    const served = named ? has(named) : undefined
    if (named && !served && kept) missing.push({ family: named, kept })
    const family = served ?? kept
    return family
      ? { family, weight: theme.weights?.[role] ?? current.values?.[role].weight ?? weight }
      : undefined
  }
  const heading = pick('heading', 700)
  const body = pick('body', 400)
  const served = [theme.fonts.heading, theme.fonts.body].some((f) => f && has(f))
  if (!served || !heading || !body) return { missing }
  const values: FontValues = {
    heading,
    body,
    scripts: current.values?.scripts ?? SCRIPTS,
  }
  return { option: { id: optionId(values), name: NAME, suits: {}, values }, missing }
}

/** px of a 0.5 fraction at the export's scale (stylepick.md 8.1: md = radius × 160) */
const RADIUS_PX = 160

/**
 * The theme's corners, border and shadows over the document's current shapes: corner radius
 * (md), border width and whether shadows are drawn. Undefined when the file names none.
 */
export function shapeValues(theme: DesignMdTheme, current?: ShapeValues): ShapeValues | undefined {
  const md = theme.radius?.md ?? theme.radius?.sm ?? theme.radius?.lg
  const radii = Object.entries(theme.radii ?? {})
  if (md === undefined && !radii.length && !theme.border && theme.shadow === undefined)
    return undefined
  const out: ShapeValues = { ...(current ?? { radius: 0, mask: 'none' }) }
  const fraction = (px: number) => (px >= 9999 ? 0.5 : Math.min(0.5, Math.max(0, px / RADIUS_PX)))
  if (md !== undefined) out.radius = fraction(md)
  // each kind of element's own corner, as the export wrote it (`--radius-card`…)
  if (radii.length)
    out.radii = {
      ...current?.radii,
      ...Object.fromEntries(radii.map(([r, px]) => [r, fraction(px!)])),
    }
  if (theme.border) {
    if (theme.border.width > 0)
      out.outline = { ...(current?.outline ?? { role: 'line' }), width: theme.border.width }
    else delete out.outline
  }
  if (theme.shadow === false) {
    delete out.shadow
    delete out.glow
  } else if (theme.shadow && !out.shadow && !out.glow)
    out.shadow = { x: 0, y: 2, blur: 8, role: 'text', alpha: 0.15 }
  return out
}

/** A Docs theme (docx a:clrScheme, hex without '#'; a:majorFont / a:minorFont; sizes in pt). */
export interface DocThemeValues {
  colors: Record<
    | 'dk1'
    | 'lt1'
    | 'dk2'
    | 'lt2'
    | 'accent1'
    | 'accent2'
    | 'accent3'
    | 'accent4'
    | 'accent5'
    | 'accent6',
    string
  >
  fonts: { major: string; minor: string }
  /** pt, when the file has a scale */
  sizes?: Partial<Record<'h1' | 'h2' | 'h3' | 'h4' | 'body', number>>
}

const bare = (hex: string) => hex.replace('#', '').toUpperCase()
const pt = (px: number) => Math.round(px * 0.75 * 2) / 2

/**
 * The document theme of a DESIGN.md: accent1 = primary, accent2 = secondary, accent3 =
 * accent, accent4–6 mixed from them; dk1 = text, lt1 = bg, dk2 = muted text, lt2 = surface;
 * the heading and body families (`fonts`, already checked against what we serve) as major
 * and minor; heading and body sizes in pt (px × 0.75) when the file gives them.
 */
export function docTheme(
  theme: DesignMdTheme,
  fonts: { major: string; minor: string },
): DocThemeValues {
  const c = colourOption(theme).values.light
  const colors: DocThemeValues['colors'] = {
    dk1: bare(c.text),
    lt1: bare(c.ground),
    dk2: bare(c.muted),
    lt2: bare(c.surface),
    accent1: bare(c.primary),
    accent2: bare(c.accent),
    accent3: bare(c.accent2),
    accent4: bare(mix(c.primary, c.text, 0.4)),
    accent5: bare(mix(c.accent, c.ground, 0.4)),
    accent6: bare(mix(c.accent2, c.text, 0.4)),
  }
  const s = theme.scale
  const sizes = s
    ? Object.fromEntries(
        (['h1', 'h2', 'h3', 'h4', 'body'] as const)
          .filter((k) => s[k] !== undefined)
          .map((k) => [k, pt(s[k]!)]),
      )
    : undefined
  return { colors, fonts, ...(sizes && Object.keys(sizes).length ? { sizes } : {}) }
}
