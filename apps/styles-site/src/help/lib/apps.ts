// SPDX-License-Identifier: Apache-2.0
// The apps of the Help site (docs/spec/help-site.md, URLs, Never disagrees with the
// app): app slug ↔ EditorKind, names from the shell dictionary, opens, saves and exports from
// apps/web/src/file-kind.ts (through AppData, lib/app-data.ts). Pure.
import type { AppData, Capability } from './app-data'
import { ALIASES, canonical } from './format-icon'

/**
 * The one table of app slugs (the app's new-link types; viewers by kind id) → the editor kind
 * and the Home card whose name and formats the page takes. `site` is Design on a website
 * canvas (Home's `web` card); `movie` is Design on a video (Home's `movie` card, the Video editor).
 * `link` is the new-link type when it is not the slug: `#/new/video` makes a new video in the
 * Video editor (slug `movie`), and the Video viewer's link is `player`.
 */
export const APP_TABLE = {
  doc: { kind: 'docs', card: 'docs' },
  sheet: { kind: 'sheets', card: 'sheets' },
  slides: { kind: 'slides', card: 'slides' },
  pdf: { kind: 'pdf', card: 'pdf' },
  design: { kind: 'design', card: 'design' },
  site: { kind: 'design', card: 'web' },
  movie: { kind: 'design', card: 'movie', link: 'video' },
  text: { kind: 'code', card: 'code' },
  music: { kind: 'music', card: 'music' },
  image: { kind: 'image', card: 'image' },
  svg: { kind: 'svg', card: 'svg' },
  audio: { kind: 'audio', card: 'audio' },
  subtitles: { kind: 'subtitles', card: 'subtitles' },
  ebook: { kind: 'ebook', card: 'ebook' },
  archive: { kind: 'archive', card: 'archive' },
  font: { kind: 'font', card: 'font' },
  email: { kind: 'email', card: 'email' },
  calendar: { kind: 'calendar', card: 'calendar' },
  notebook: { kind: 'notebook', card: 'notebook' },
  video: { kind: 'video', card: 'video', link: 'player' },
  model: { kind: 'model', card: 'model' },
  paged: { kind: 'paged', card: 'paged' },
  cad: { kind: 'cad', card: 'cad' },
} as const
export type AppSlug = keyof typeof APP_TABLE
export const APP_SLUGS = Object.keys(APP_TABLE) as AppSlug[]
export const isAppSlug = (slug: string): slug is AppSlug => Object.hasOwn(APP_TABLE, slug)
/** the app's new-link type (`#/new/<type>`) */
export const linkOf = (slug: AppSlug): string => {
  const entry = APP_TABLE[slug]
  return 'link' in entry ? entry.link : slug
}
/** every app's new-link type, in the slugs' order */
export const APP_LINKS = APP_SLUGS.map(linkOf)

/**
 * Names the owner decided before the shell dictionary has them (a Home card id → its name).
 * Delete a line when the shell's `label_<id>` says the same; the test
 * `app names are the shell's names` fails until it is deleted.
 */
export const NAMES_AHEAD_OF_SHELL: Record<string, string> = {}

/** the kind's slug: an editor kind's own page (Design, not Website & App or Video, for `.glad`) */
const SLUG_OF_KIND: Record<string, AppSlug> = Object.fromEntries(
  APP_SLUGS.filter((s) => s !== 'site' && s !== 'movie').map((s) => [APP_TABLE[s].kind, s]),
)
/** a Home card's (or a viewer's) slug */
const SLUG_OF_CARD: Record<string, AppSlug> = Object.fromEntries(
  APP_SLUGS.map((s) => [APP_TABLE[s].card, s]),
)

/** the `.glad` document kind each Design-based app makes (conversions.md 10.1, `docKind`) */
const DOC_KIND: Partial<Record<AppSlug, string>> = {
  slides: 'deck',
  design: 'design',
  site: 'site',
  movie: 'video',
}

/**
 * Whether an app does a conversion of the capability table: its kind does it, and for the
 * design editor's targets that hold only for some `.glad` kinds, the app's own kind is one of
 * them; Presentation also does the design editor's conversions of a deck (a `.glad` deck).
 */
export function appDoes(slug: AppSlug, c: Capability): boolean {
  const docKind = DOC_KIND[slug]
  const fits = !c.docKind || !docKind || c.docKind.includes(docKind)
  if (APP_TABLE[slug].kind === c.kind) return fits
  return slug === 'slides' && c.kind === 'design' && fits
}

/** the canonical extension list, each format once, in the given order */
const formats = (list: readonly string[]) => [...new Set(list.map(canonical))]

export function makeApps(data: AppData) {
  const isViewer = (slug: AppSlug) => data.viewerKinds.includes(APP_TABLE[slug].kind)
  const card = (slug: AppSlug) => data.homeCategories.find((c) => c.id === APP_TABLE[slug].card)
  return {
    data,
    slugs: APP_SLUGS,
    editors: APP_SLUGS.filter((s) => !isViewer(s)),
    viewers: APP_SLUGS.filter(isViewer),
    isViewer,
    kindOf: (slug: AppSlug) => APP_TABLE[slug].kind,
    /**
     * the app's name in a language: the shell's Home card title (`label_<card>`) in it, or an
     * English name decided ahead; English where the language has none
     */
    nameOf: (slug: AppSlug, lang = 'en'): string => {
      const id = APP_TABLE[slug].card
      const own = lang === 'en' ? NAMES_AHEAD_OF_SHELL[id] : data.labelsIn[lang]?.[id]
      return own ?? data.labels[id] ?? slug
    },
    /** the app's new link, on the site's own origin (URLs, Buttons) */
    newLink: (slug: AppSlug) => `/#/new/${linkOf(slug)}`,
    /**
     * what the app opens, saves and exports (shell.md, Format bubbles; other spellings folded
     * in): an editor's Home card lists; a viewer opens its kind's extensions, saves nothing and
     * exports what its Save As converts to (the capability table) and its `alsoExports`
     */
    formatsOf: (slug: AppSlug): { opens: string[]; saves: string[]; exports: string[] } => {
      const c = card(slug)
      if (c)
        return { opens: formats(c.opens), saves: formats(c.saves), exports: formats(c.exports) }
      const kind = APP_TABLE[slug].kind
      return {
        opens: formats(data.editors[kind]?.extensions ?? []),
        saves: [],
        exports: formats([
          ...data.conversions.filter((x) => x.kind === kind).map((x) => x.to),
          ...(data.editors[kind]?.alsoExports ?? []),
        ]),
      }
    },
    /** the app that does a conversion: its kind's page, a design target's `.glad` kind's app */
    appFor: (c: Capability): AppSlug | undefined =>
      c.kind === 'design' && c.docKind
        ? APP_SLUGS.find(
            (slug) => (APP_TABLE[slug].kind === 'design' || slug === 'slides') && appDoes(slug, c),
          )
        : SLUG_OF_KIND[c.kind],
    /** the apps that open a format (its id): the default first, as the app chooses */
    appsOpening: (ext: string): AppSlug[] => {
      const spellings = [
        ext,
        ...Object.entries(ALIASES)
          .filter(([, to]) => to === ext)
          .map(([from]) => from),
      ]
      // the editors that open it (fileKind, then File › Open with: editorChoiceFor)
      const kinds = spellings.flatMap((e) => data.opensIn[e] ?? [])
      const slugs = kinds.map((k) => SLUG_OF_KIND[k])
      // then every Home card that saves it (`.glad`: Design, Presentation, Website & App, Video)
      for (const c of data.homeCategories)
        if (spellings.some((e) => c.saves.includes(e))) slugs.push(SLUG_OF_CARD[c.id])
      return [...new Set(slugs.filter((s): s is AppSlug => !!s))]
    },
  }
}
export type Apps = ReturnType<typeof makeApps>
