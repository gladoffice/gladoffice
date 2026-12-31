// SPDX-License-Identifier: Apache-2.0
/**
 * A style's prompt for an AI that makes something in the style (docs/spec/stylepick.md 8.1): a
 * reference, never a rigid spec. Composed from one style's prompt data in one language.
 */
import { fontSiteBase } from '@gladoffice/fonts/sites'
import {
  checkSection,
  shareText,
  typeLines,
  type CheckStrings,
  type NeverStrings,
  type PromptArea,
  type PromptType,
} from './style-fields'

export type PromptPurpose = 'template' | 'user' | 'ai'
export type PromptKind =
  'deck' | 'poster' | 'site' | 'doc' | 'social' | 'card' | 'designmd' | 'picture' | 'video'
export type PageKind = Exclude<PromptKind, 'picture' | 'designmd' | 'video'>

/** the motion personalities of data/motion.json */
export type MotionPersonality = 'calm' | 'smooth' | 'spring' | 'stop-motion' | 'showcase'
/** the entrance and emphasis effects the motion options use */
export type MotionEffect =
  | 'fade'
  | 'fly-up'
  | 'fly-left'
  | 'zoom'
  | 'wipe'
  | 'typewriter'
  | 'pulse'
  | 'grow'
  | 'teeter'
  | 'spin'
/** the scene transitions the motion options use */
export type MotionTransition =
  | 'fade'
  | 'dissolve'
  | 'push'
  | 'wipe'
  | 'zoom'
  | 'cover'
  | 'uncover'
  | 'split'
  | 'morph'
  | 'circle'
export type MotionPart = 'heading' | 'text' | 'picture' | 'other'
/** the style families of data/families.json; a video names the kind of subject that acts */
export type PromptFamily =
  | 'photo'
  | 'painting'
  | 'drawing'
  | 'print'
  | 'craft'
  | 'digital'
  | 'art-movement'
  | 'east-asian'
  | 'world-folk'
  | 'design'
  | 'animation'
  | 'genre'
  | 'literature'
  | 'profession'
  | 'world-contemporary'

/**
 * A style's motion for a video (8.1, Video): its default motion option, or the first
 * alternative that moves, with the personality it belongs to and that personality's energy.
 */
export interface PromptMotion {
  personality: MotionPersonality
  /** 1 to 10, from data/motion.json */
  energy: number
  entrance: Record<MotionPart, MotionEffect | null>
  /** ms */
  duration: Record<MotionPart, number>
  /** ms between entrances in reading order */
  stagger: number
  emphasis?: MotionEffect
  transition: { effect: MotionTransition; duration: number }
}

export interface PromptLines {
  name: string
  /** a divider's width, px at a 1000 px wide page */
  px: number
  compound?: 'dbl' | 'thickThin' | 'thinThick' | 'tri'
  dash?: 'dashed' | 'dotted' | 'dash-dot'
}

export interface PromptShapes {
  name: string
  /** corner radius as a fraction of the short side, or a picture mask */
  corners: number | 'mask'
  shadow: boolean
  glow: boolean
  outlined: boolean
}

export interface PromptLayout {
  id: string
  name: string
  how: string
}

/** where a prompt tells the AI to load the style's fonts from (8.1, Fonts) */
export type FontSource = 'gladoffice' | 'google' | 'download'
/** the scripts whose faces a prompt can name besides the Latin ones */
export type PromptScript = 'zh' | 'ja' | 'ko'
const CJK_SCRIPTS: readonly PromptScript[] = ['zh', 'ja', 'ko']
export type PromptFontRole =
  'heading' | 'body' | 'accent' | `${PromptScript}-heading` | `${PromptScript}-body`

/** One family a prompt names, with every role it plays (8.1, Fonts). */
export interface PromptFont {
  /** the family name, the same on the font site, in its font.css and on Google Fonts */
  family: string
  /** its folder on the font site: `<slug>/font.css`, `<slug>/<slug>-<face>.zip` */
  slug: string
  roles: PromptFontRole[]
  /** the weights its roles use */
  weights: number[]
  /**
   * the faces those weights need, by name (`400`, `100-900`, `400-italic`): one zip each on
   * the font site, holding a `font-<face>.css`
   */
  downloads: string[]
  /** the generic family to fall back to */
  generic: 'serif' | 'sans-serif' | 'monospace' | 'cursive'
  /** the weights Google Fonts serves; absent for a family not on Google Fonts */
  google?: number[]
}

/** Everything a style prompt says about one style, in one language (static data). */
export interface StylePromptData {
  id: string
  name: string
  summary: string
  look: string
  accent: string
  avoid: string
  /**
   * What the style never uses, one sentence each, in the data's language: the build renders the
   * style's never list (data/never.json; 4.5) and ships it outside the language buckets (8.1,
   * Final check). Absent for a style without a list.
   */
  never?: string | string[]
  /** the image prompt template in the data's language (English until translated), `{subject}` once */
  image: string
  /**
   * For a translated `image`: the default picture avoid items its English source already
   * rules out (`no text`, `no logos`…), which a translated pattern cannot be read for.
   */
  imageRules?: Exclusion[]
  voice: string
  /** each colour role's share of the area (8.1, Prompt fields; data/prompt-fields.json) */
  area?: PromptArea
  /** the type behaviour per tier (8.1, Prompt fields; data/prompt-fields.json) */
  type?: PromptType
  /** which set leads: a dark-led style shows its dark set first */
  lead: 'light' | 'dark'
  /** a style that is always light or always dark (luminance ±2) shows only that set */
  only: boolean
  palette: Record<'light' | 'dark', Record<string, string>>
  fonts: {
    heading: string
    body: string
    accent?: string
    cjk: string
    /** every family above as a font to load (8.1, Fonts) */
    faces?: PromptFont[]
  }
  lines: PromptLines
  shapes: PromptShapes
  photos: string
  icons: { name: string; library: 'Lucide' | 'Phosphor'; weight: string }
  density: { name: string; summary: string }
  /** two to four layouts to vary between, the style's favourite first */
  layouts: PromptLayout[]
  /** the facts a DESIGN.md derives its tokens from (8.1, DESIGN.md) */
  design?: PromptDesign
  /** the style's motion, for a video prompt (8.1, Video) */
  motion?: PromptMotion
  /** the style's family (data/styles.json), for a video's subject: set by `stylePrompt` from
   * the shared table `families.ts`, never stored in the prompt data (8.1, Video) */
  family?: PromptFamily
}

/** A colour role of the style's palette, as the shape item names it. */
type PromptRole = string

/**
 * The style's own values behind a DESIGN.md: its density, its font weights, the first of its
 * shape options without a picture mask (the corners, border and shadow of every component)
 * and its texture.
 */
export interface PromptDesign {
  density: 'sparse' | 'medium' | 'dense'
  weights: { heading: number; body: number; accent?: number; bold?: number }
  shape: {
    /** fraction of the shorter side, 0–0.5 */
    radius: number
    /** `pill` makes controls fully round */
    pill?: boolean
    shadow?: {
      x: number
      y: number
      blur: number
      role: PromptRole
      alpha: number
      inner?: boolean
    }
    glow?: { role: PromptRole; size: number }
    outline?: { width: number; role: PromptRole; style?: 'dashed'; alpha?: number }
    /** translucent panels over a blurred background */
    glass?: boolean
    /** corners of their own per kind of element, fractions 0–0.5 (4.2, Per-element radius) */
    radii?: Partial<Record<'card' | 'button' | 'input' | 'image' | 'badge', number>>
  }
  /** the default texture's name, absent for none */
  texture?: string
}

export interface PromptStrings {
  /** the language's punctuation: zh and ja use full-width marks and no spaces */
  punct: { colon: string; stop: string; space: string; open: string; close: string }
  /** headings in the order the prompt uses them */
  look: string
  palette: string
  type: string
  detail: string
  composition: string
  pictures: string
  avoid: string
  accentOnly: string
  forKind: (name: string, kind: PageKind) => string
  forUser: (name: string) => string
  forAi: (name: string) => string
  roles: Record<string, string>
  lightSet: string
  darkSet: string
  voiceLabel: string
  heading: string
  body: string
  accentFace: string
  cjk: string
  lines: string
  shapes: string
  photos: string
  icons: string
  density: string
  lineDetail: (l: PromptLines) => string
  shapeDetail: (s: PromptShapes) => string
  vary: string
  plan: Record<PageKind, (layouts: string[]) => string>
  /** One paragraph for an image model, opening with the data's own image pattern. */
  picture: {
    lead: string
    palette: string
    roles: Record<'ground' | 'text' | 'primary' | 'accent' | 'accent2', string>
    aspect: string
    avoid: string
    /** the default avoid items, each dropped when the image pattern already rules it out */
    exclusions: Record<Exclusion, string>
  }
  subject: string
  reference: string
  answerIn?: string
  /**
   * The example links a user prompt may end with (8.1): a heading, a line on how to use them
   * (an AI without web access skips them), and labels for a live web page, a style picture
   * and a template preview. A language without them uses English (`stylePrompt`).
   */
  examples?: {
    title: string
    intro: string
    page: string
    picture: string
    preview: string
    /** the colon after a label, when it is not the language's own (English labels elsewhere) */
    colon?: string
  }
  /**
   * The Fonts section (8.1): how to load the style's fonts from the chosen source. A
   * language without it uses English (`stylePrompt`).
   */
  fonts?: {
    title: string
    roles: Record<PromptFontRole, string>
    /** the intro of each source; `download` is followed by `steps` */
    gladoffice: string
    google: string
    /** before the fonts Google Fonts does not have, linked from the GladOffice font site */
    googleMissing: string
    download: string
    steps: string[]
    zip: string
    folder: string
    /** the last line of every source */
    fallback: string
    /** the colon after a label, when it is not the language's own (English labels elsewhere) */
    colon?: string
  }
  /** a user prompt made for a kind opens with this line; absent, with `forKind` */
  forUserKind?: (name: string, kind: PageKind) => string
  /** the fixed words of a DESIGN.md (8.1, DESIGN.md); `{token}`s are filled in */
  designmd: DesignMdStrings
  /**
   * The words of a video prompt (8.1, Video); `{token}`s are filled in. A language without
   * them uses English (`stylePrompt`).
   */
  video?: VideoStrings
  /**
   * The type tiers, the strongest-moves line and the final check list (8.1, Prompt fields and
   * Final check). A language without them uses English (`stylePrompt`).
   */
  check?: CheckStrings
  /**
   * The words the build renders a style's never list with (4.5; 8.1, Final check). A language
   * without them, or with a stale block, uses English.
   */
  never?: NeverStrings
}

/** The fixed words of a video prompt's opening line and its Motion and Video sections. */
export interface VideoStrings {
  /** `{name}`: the opening line */
  intro: string
  /** the two section headings */
  motion: string
  rules: string
  /** one sentence per personality, with its easing */
  personalities: Record<MotionPersonality, string>
  parts: Record<MotionPart, string>
  /** `{part}`, `{effect}`, `{ms}`, `{frames}` */
  entrance: string
  /** `{ms}`, `{frames}` */
  stagger: string
  /** `{min}`, `{max}`: ms, 50–60 % of the title's arrival */
  exit: string
  /** `{effect}` */
  emphasis: string
  noEmphasis: string
  /** `{effect}`, `{ms}`, `{frames}`: the style's signature transition */
  transition: string
  /** each entrance and emphasis effect in words */
  effects: Record<MotionEffect, string>
  /** each transition in words, as a cut with a cause on screen */
  transitions: Record<MotionTransition, string>
  /**
   * The Video section's lines, the style's own: the film rules are the motion guide's, which
   * the prompt ends with (8.1, Video). `shots` has `{min}` and `{max}` seconds.
   */
  frame: string
  shots: string
  /** `{subject}`: the subject that acts, from `subjects` by the style's family */
  subject: string
  subjects: Record<PromptFamily, string>
  /**
   * The medium's craft by family: its moves and camera, a pitfall with its mend, its sounds.
   * A family or a language without one has no such line.
   */
  craft?: Partial<Record<PromptFamily, string>>
}

/** The fixed words of a DESIGN.md, a specification: "use", "always", "never". */
export interface DesignMdStrings {
  title: string
  intro: string
  colours: string
  lightScheme: string
  darkScheme: string
  oneScheme: string
  /** what each colour token is for, by token name without `--color-` */
  tokens: Record<
    | 'bg'
    | 'surface'
    | 'text'
    | 'text-muted'
    | 'primary'
    | 'secondary'
    | 'accent'
    | 'border'
    | 'on-primary',
    string
  >
  css: string
  pass: string
  /** `{fg}` on `{bg}` at `{ratio}`:1 */
  pair: string
  typography: string
  families: string
  scale: string
  /** the scale table's header cells */
  scaleHead: string
  levels: Record<'display' | 'h1' | 'h2' | 'h3' | 'h4' | 'body' | 'small' | 'caption', string>
  weights: string
  accentWeight: string
  leading: string
  space: string
  spacing: string
  corners: string
  pillCorners: string
  border: string
  noBorder: string
  shadows: string
  noShadow: string
  rules: string
  surface: string
  glass: string
  texture: string
  components: string
  componentsIntro: string
  states: Record<'hover' | 'active' | 'focus' | 'disabled' | 'selected', string>
  parts: Record<
    | 'primary'
    | 'secondary'
    | 'ghost'
    | 'input'
    | 'card'
    | 'nav'
    | 'chip'
    | 'link'
    | 'table'
    | 'dialog'
    | 'icons',
    string
  >
  layout: string
  patterns: string
  grid: string
  breakpoints: string
  steps: Record<'small' | 'medium' | 'large' | 'wide', string>
  pictures: string
  photos: string
  frames: string
  pattern: string
  materials: string
  slides: string
  documents: string
  posters: string
  never: string
  tokensOnly: string
  /** a pair below AA */
  failing: string
}

interface PromptOptions {
  purpose: PromptPurpose
  /** a DESIGN.md is `composeDesignMd`'s */
  kind?: Exclude<PromptKind, 'designmd'>
  /** a `user` prompt made for `kind`: the kind's opening line and page plan (8.1) */
  plan?: boolean
  length?: 'short' | 'full'
  /** absolute addresses of examples of the style in use, for a `user` prompt (8.1) */
  examples?: PromptExample[]
  /** a Fonts section telling the AI how to load the fonts (8.1, Fonts) */
  fonts?: PromptFontOptions
  /** the design text a full `user` prompt ends with, after everything else (8.1) */
  guide?: PromptGuide
  /** the video motion guide a video prompt ends with, after the design guide (8.1, Video) */
  motion?: PromptGuide
}

/**
 * A design text in English markdown under its own English heading: the caller's copy of
 * artboard's DESIGN_GUIDE or DESIGN_RULES, so the stylepick bundles never carry it (8.1).
 */
export interface PromptGuide {
  title: string
  text: string
}

/** the section a full user prompt ends with (`composePrompt`, `withGuide`) */
export const guideSection = (g: PromptGuide) => `## ${g.title}\n\n${g.text.trim()}\n`

export interface PromptFontOptions {
  source: FontSource
  /**
   * the font sites, absolute, ending in `/`, in order (a family's slug gives its site:
   * `fontSite`), or one base for every family (a placeholder the page fills in per family)
   */
  base?: string | readonly string[]
  /** the CJK scripts whose faces to name; default none */
  scripts?: readonly PromptScript[]
}

/** the GladOffice font sites, in order, the default source of a prompt's fonts */
const FONT_SITES: readonly string[] = [
  'https://font0.gladoffice.com/',
  'https://font1.gladoffice.com/',
]

/** the folder of the family `slug` on its font site */
export const fontFolderUrl = (slug: string, base: string | readonly string[] = FONT_SITES) =>
  `${typeof base === 'string' ? base : fontSiteBase(base, slug)}${slug}/`
/** a family's stylesheet on the font site */
const fontCssUrl = (slug: string, base?: string | readonly string[]) =>
  `${fontFolderUrl(slug, base)}font.css`
/** one face of a family: its files, licence and relative stylesheet, as a zip on the font site */
const fontZipUrl = (slug: string, face: string, base?: string | readonly string[]) =>
  `${fontFolderUrl(slug, base)}${slug}-${face}.zip`

/** the weights to ask Google for: each one used, else the nearest Google serves */
function googleWeights(f: PromptFont): number[] {
  const offered = f.google ?? []
  const near = (w: number) =>
    offered.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a), offered[0] ?? w)
  return [...new Set(f.weights.map((w) => (offered.includes(w) ? w : near(w))))].sort(
    (a, b) => a - b,
  )
}

/** One Google Fonts css2 address for the fonts it has, or '' for none. */
function googleFontsUrl(fonts: readonly PromptFont[]): string {
  const families = fonts
    .filter((f) => f.google)
    .map((f) => {
      const w = googleWeights(f)
      const name = f.family.replaceAll(' ', '+')
      return w.length === 1 && w[0] === 400
        ? `family=${name}`
        : `family=${name}:wght@${w.join(';')}`
    })
  return families.length
    ? `https://fonts.googleapis.com/css2?${families.join('&')}&display=swap`
    : ''
}

const link = (href: string) => `\`<link rel="stylesheet" href="${href}">\``
const fontFamily = (f: PromptFont) => `\`font-family: '${f.family}', ${f.generic};\``

/** The Fonts section's lines (8.1), [] without fonts or strings. */
export function fontLines(
  d: StylePromptData,
  s: PromptStrings,
  o: PromptFontOptions,
): { title: string; lines: string[] } {
  const t = s.fonts
  const all = d.fonts.faces ?? []
  if (!t || !all.length) return { title: '', lines: [] }
  const base = o.base ?? FONT_SITES
  const scripts = o.scripts ?? []
  const wanted = all
    .map((f) => ({
      ...f,
      roles: f.roles.filter(
        (r) => !r.includes('-') || scripts.includes(r.split('-')[0] as PromptScript),
      ),
    }))
    .filter((f) => f.roles.length)
  const roles = (f: PromptFont) => f.roles.map((r) => t.roles[r]).join(' / ')
  const colon = t.colon ?? s.punct.colon
  const lines: string[] = []
  if (o.source === 'google') {
    const url = googleFontsUrl(wanted)
    const missing = wanted.filter((f) => !f.google)
    if (url) {
      lines.push(t.google, link(url))
      for (const f of wanted.filter((f) => f.google))
        lines.push(`- ${roles(f)}${colon}${fontFamily(f)}`)
    }
    if (missing.length) {
      lines.push(url ? t.googleMissing : t.gladoffice)
      for (const f of missing)
        lines.push(
          `- ${roles(f)}${colon}${f.family}`,
          `  ${link(fontCssUrl(f.slug, base))}`,
          `  ${fontFamily(f)}`,
        )
    }
  } else if (o.source === 'download') {
    lines.push(t.download, ...t.steps)
    for (const f of wanted)
      lines.push(
        `- ${roles(f)}${colon}${f.family}`,
        ...f.downloads.map((face) => `  ${t.zip}${colon}${fontZipUrl(f.slug, face, base)}`),
        `  ${t.folder}${colon}fonts/${f.slug}/`,
        ...f.downloads.map((face) => `  ${link(`fonts/${f.slug}/font-${face}.css`)}`),
        `  ${fontFamily(f)}`,
      )
  } else {
    lines.push(t.gladoffice)
    for (const f of wanted)
      lines.push(
        `- ${roles(f)}${colon}${f.family}`,
        `  ${link(fontCssUrl(f.slug, base))}`,
        `  ${fontFamily(f)}`,
      )
  }
  lines.push(t.fallback)
  return { title: t.title, lines }
}

/** an example of the style in use: a live web page, a style picture or a template preview */
export interface PromptExample {
  kind: 'page' | 'picture' | 'preview'
  url: string
}

/** The example links section (8.1), '' without links or strings. */
export function examplesSection(s: PromptStrings, examples: readonly PromptExample[]): string {
  const e = s.examples
  if (!e || !examples.length) return ''
  const colon = e.colon ?? s.punct.colon
  return [
    `## ${e.title}`,
    e.intro,
    ...examples.map((x) => `- ${e[x.kind]}${colon}${x.url}`),
    '',
  ].join('\n')
}

const ROLE_ORDER = ['ground', 'surface', 'text', 'muted', 'primary', 'accent', 'accent2', 'line']

/** the colour sets a prompt shows, the leading one first */
const shownSets = (d: StylePromptData, both: boolean) =>
  ((d.lead === 'dark' ? ['dark', 'light'] : ['light', 'dark']) as ('light' | 'dark')[]).slice(
    0,
    both && !d.only ? 2 : 1,
  )

/** a role's share in brackets (" (about 60 %)"), '' without a share or the words for it */
const share = (d: StylePromptData, s: PromptStrings, role: string) => {
  const text = s.check ? shareText(d, role, s.check) : ''
  return text && `${s.punct.open}${text}${s.punct.close}`
}

function paletteLines(d: StylePromptData, s: PromptStrings, both: boolean): string[] {
  return shownSets(d, both).flatMap((set) => [
    `${set === 'light' ? s.lightSet : s.darkSet}${s.punct.colon.trimEnd()}`,
    ...ROLE_ORDER.map((r) => `- ${d.palette[set][r]} ${s.roles[r]}${share(d, s, r)}`),
  ])
}

// These clauses describe pages or typography, not an image's medium or appearance.
const PAGE_WORDS =
  /\b(?:pages?|slides?|web(?:site)?s?|layouts?|fonts?|typefaces?|typography|headings?|titles?|text|navigation|buttons?|panels?|catalogue numbers|track lists?|sans|CSS|HTML|polices?|titres?|textes?|numéros de catalogue|tipograf\w*|títulos?|letra|catálogo|páginas?)\b|字体|字号|标题|无衬线|导航|编号|書体|タイトル|サンセリフ|ナビゲーション|カタログ番号|文字|ページ|서체|제목|산세리프|탐색|카탈로그|글자|페이지|乱到没有中心/i
const NEUTRAL_PHOTOS = /^(?:Natural|Naturel|自然|ナチュラル|자연스럽게)$/i
export type Exclusion = 'text' | 'logos' | 'watermarks' | 'brands' | 'people'
// How an English image pattern rules out each default avoid item.
const STATED: Record<Exclusion, RegExp> = {
  // "no readable words": the pattern keeps unreadable letter shapes, so all lettering is not avoided
  text: /\bno (?:readable )?(?:text|letter(?:s|ing)|words)\b/i,
  logos: /\bno logos?\b/i,
  watermarks: /\bno watermarks?\b/i,
  brands: /\bno (?:real )?brands?\b/i,
  people: /\bno (?:real )?people\b/i,
}
/** the default avoid items an English image pattern already rules out */
export const statedExclusions = (pattern: string): Exclusion[] =>
  (Object.keys(STATED) as Exclusion[]).filter((key) => STATED[key].test(pattern))
const sentences = (text: string) => text.split(/(?<=[.!?])\s+|(?<=[。！？])/u)

function picturePrompt(d: StylePromptData, s: PromptStrings): string {
  const p = s.picture
  const { colon, stop, space } = s.punct
  const pattern = d.image.replaceAll('{subject}', '[subject]').replace(/\s+/g, ' ').trim()
  const end = (text: string) => text && (/[.!?。！？]$/.test(text) ? text : text + stop)
  const relevant = (text: string, list = false) => {
    const parts = list ? text.split(/[,;，；、]|\s+y\s+(?=las páginas)/u) : sentences(text)
    return parts
      .map((part) => part.trim())
      .filter(
        (part) =>
          part && !PAGE_WORDS.test(part) && !pattern.toLowerCase().includes(part.toLowerCase()),
      )
      .join(list ? (space ? ', ' : '、') : space)
  }
  const palette = (['ground', 'text', 'primary', 'accent', 'accent2'] as const)
    .filter((role) => d.palette[d.lead][role])
    .map((role) => `${d.palette[d.lead][role]}${space}${p.roles[role]}${share(d, s, role)}`)
    .join(space ? ', ' : '、')
  // Shapes describes picture-frame masks and corners; geometry inside the image is in look/image.
  const photos = NEUTRAL_PHOTOS.test(d.photos) ? '' : relevant(d.photos)
  const stated = d.imageRules ?? statedExclusions(pattern)
  const exclusions = (Object.keys(STATED) as Exclusion[])
    .filter((key) => !stated.includes(key))
    .map((key) => p.exclusions[key])
    .join(space ? ', ' : '、')
  const avoid = [exclusions, relevant(d.avoid, true)].filter(Boolean).join(space ? '; ' : '；')
  // The pattern names the subject and leads; the rest adds only what it does not say.
  return (
    [
      end(pattern.includes('[subject]') ? pattern : `[subject]${stop}${space}${pattern}`),
      end(p.lead.replace('{name}', d.name)),
      end(relevant(d.summary, PAGE_WORDS.test(d.summary))),
      end(relevant(d.look)),
      end(photos),
      palette && end(p.palette + colon + palette),
      end(p.aspect),
      avoid && end(p.avoid + colon + avoid),
    ]
      .filter(Boolean)
      .join(space) + '\n'
  )
}

/** frames at 30 fps */
const frames = (ms: number) => String(Math.round((ms * 30) / 1000))
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (all, key: string) => values[key] ?? all)
/** a shot's length in seconds by the motion personality's energy (8.1, Video) */
const shotLength = (energy = 5) => (energy <= 3 ? [2.5, 4] : energy <= 6 ? [2, 3.5] : [1.5, 3])
/** ms to the nearest 10 */
const ms10 = (ms: number) => String(Math.round(ms / 10) * 10)
const PARTS: MotionPart[] = ['heading', 'text', 'picture', 'other']

/** The Motion lines of a video prompt (8.1, Video), [] without motion data. */
function motionLines(m: PromptMotion | undefined, v: VideoStrings): string[] {
  if (!m) return []
  const time = (ms: number) => ({ ms: String(ms), frames: frames(ms) })
  return [
    v.personalities[m.personality],
    ...PARTS.flatMap((part) => {
      const effect = m.entrance[part]
      return effect
        ? [
            `- ${fill(v.entrance, { part: v.parts[part], effect: v.effects[effect], ...time(m.duration[part]) })}`,
          ]
        : []
    }),
    `- ${fill(v.stagger, time(m.stagger))}`,
    `- ${fill(v.exit, { min: ms10(m.duration.heading * 0.5), max: ms10(m.duration.heading * 0.6) })}`,
    `- ${m.emphasis ? fill(v.emphasis, { effect: v.effects[m.emphasis] }) : v.noEmphasis}`,
    `- ${fill(v.transition, { effect: v.transitions[m.transition.effect], ...time(m.transition.duration) })}`,
  ]
}

/** The Video section's lines (8.1, Video): the frame, the shot length and subject by style. */
function videoLines(d: StylePromptData, v: VideoStrings): string[] {
  const [min, max] = shotLength(d.motion?.energy)
  const family = d.family ?? 'design'
  const craft = v.craft?.[family]
  return [
    v.frame,
    fill(v.shots, { min: String(min), max: String(max) }),
    fill(v.subject, { subject: v.subjects[family] }),
    ...(craft ? [craft] : []),
  ].map((line) => `- ${line}`)
}

/** A picture paragraph, or markdown with short sections, in the data's language. */
export function composePrompt(d: StylePromptData, s: PromptStrings, o: PromptOptions): string {
  if (o.kind === 'picture') return picturePrompt(d, s)
  const full = o.length !== 'short'
  /** a video prompt: its own opening line, Motion and Video sections, no page plan (8.1, Video) */
  const video = o.kind === 'video' ? (s.video ?? null) : undefined
  if (video === null) throw new Error('a video prompt needs the video strings')
  const kind: PageKind = o.kind === undefined || o.kind === 'video' ? 'deck' : o.kind
  /** the kind's opening line and page plan: always for a template, for a user when asked */
  const planned =
    !video && (o.purpose === 'template' || (o.purpose === 'user' && !!o.plan && !!o.kind))
  const { colon, stop, space, open, close } = s.punct
  const out: string[] = []
  const section = (title: string, ...lines: (string | false | undefined)[]) => {
    const body = lines.filter((l): l is string => !!l && l.trim() !== '')
    if (body.length) out.push(`## ${title}`, ...body, '')
  }
  const item = (label: string, value: string, detail?: string) =>
    `- ${label}${colon}${value}${detail ? `${open}${detail}${close}` : ''}`
  const intro = video
    ? fill(video.intro, { name: d.name })
    : planned
      ? (o.purpose === 'user' && s.forUserKind ? s.forUserKind : s.forKind)(d.name, kind)
      : o.purpose === 'user'
        ? s.forUser(d.name)
        : s.forAi(d.name)
  out.push(`# ${d.name}`, '', `${intro}${space}${d.summary}`, s.reference, '')
  section(
    s.look,
    d.look,
    o.purpose !== 'ai' && full && d.voice && `${s.voiceLabel}${colon}${d.voice}`,
    o.purpose !== 'ai' && s.check?.strongest,
  )
  const both = o.purpose !== 'user' || full
  section(s.palette, ...paletteLines(d, s, both))
  section(
    s.type,
    item(s.heading, d.fonts.heading),
    item(s.body, d.fonts.body),
    d.fonts.accent && item(s.accentFace, d.fonts.accent),
    o.purpose !== 'user' && `${s.cjk}${colon}${d.fonts.cjk}${stop}`,
    ...(s.check ? typeLines(d, s.check) : []),
  )
  if (o.fonts) {
    const f = fontLines(d, s, o.fonts)
    if (f.lines.length) out.push(`## ${f.title}`, ...f.lines, '')
  }
  section(
    s.detail,
    item(s.lines, d.lines.name, s.lineDetail(d.lines)),
    item(s.shapes, d.shapes.name, s.shapeDetail(d.shapes)),
    item(s.photos, d.photos),
    full && item(s.icons, d.icons.name, `${d.icons.library}, ${d.icons.weight}`),
  )
  section(
    s.composition,
    `${s.density}${colon}${d.density.name}${stop}${space}${d.density.summary}`,
    s.vary,
    ...d.layouts.map((l) => `- **${l.name}${stop}**${space}${l.how}`),
    !video && (o.purpose !== 'user' || planned) && s.plan[kind](d.layouts.map((l) => l.name)),
  )
  if (video) {
    section(video.motion, ...motionLines(d.motion, video))
    section(video.rules, ...videoLines(d, video))
  }
  if (o.purpose !== 'ai')
    section(s.pictures, '`' + d.image + '`', o.purpose === 'template' && s.subject)
  section(s.avoid, d.avoid)
  if (full && o.purpose === 'user') section(s.accentOnly, d.accent)
  // the last part of the style's own text in full user and template prompts (8.1, Final check)
  if (full && o.purpose !== 'ai' && s.check)
    out.push(
      ...checkSection(d, s, s.check, {
        schemes: shownSets(d, both),
        names: { light: s.lightSet, dark: s.darkSet },
        // a design guide ends with its own render-and-review request (styles-site.md, Prompt)
        preview: !(o.purpose === 'user' && o.guide),
        // a template prompt names every CJK face (its CJK line), a user prompt its Fonts section's
        scripts: o.purpose === 'user' ? (o.fonts?.scripts ?? []) : CJK_SCRIPTS,
      }),
    )
  if (s.answerIn) out.push(s.answerIn, '')
  const links = o.purpose === 'user' ? examplesSection(s, o.examples ?? []) : ''
  const guide = full && o.purpose === 'user' && o.guide ? guideSection(o.guide) : ''
  const motion = video && o.motion ? guideSection(o.motion) : ''
  return [out.join('\n').trim() + '\n', links, guide, motion].filter(Boolean).join('\n')
}
