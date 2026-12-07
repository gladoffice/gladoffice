// SPDX-License-Identifier: Apache-2.0
import type { EditorKind } from '@gladoffice/platform'
import { homePageCards, type HomePageId } from './shell-registry'
import { markGithub } from './vendor/octicons/mark-github'
import {
  AppWindow,
  Astroid,
  AudioLines,
  Binary,
  BookCopy,
  BookOpen,
  Box,
  CalendarDays,
  Clapperboard,
  DraftingCompass,
  Eye,
  FileArchive,
  Film,
  Mail,
  NotebookText,
  Type,
  Check,
  CloudCheck,
  CodeXml,
  Copy,
  FileText,
  FolderOpen,
  Languages,
  List,
  Minus,
  Palette,
  PenTool,
  Moon,
  Image,
  Music,
  Presentation,
  Sheet,
  Square,
  Sun,
  Volume2,
  Settings,
  SquarePen,
  type IconNode,
} from './vendor/lucide/icons'

const paths: Record<
  | EditorKind
  | 'open'
  | 'close'
  | 'sun'
  | 'moon'
  | 'ai'
  | 'search'
  | 'language'
  | 'info'
  | 'install'
  | 'settings'
  | 'arrowLeft'
  | 'arrowRight'
  | 'playing'
  | 'paused'
  | 'list'
  | 'check'
  | 'cloudCheck'
  | 'minimize'
  | 'maximize'
  | 'restore'
  | 'annotate',
  string
> = {
  docs: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 12h6M10 16h6"/>',
  sheets:
    '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M10 4v16M4 15h16M15 10v10"/>',
  slides:
    '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v4M8 21h8M7 9h4M7 12h7"/>',
  code: '<path d="m8 7-5 5 5 5m8-10 5 5-5 5m-3-13-2 16"/>',
  music: stroked(Music),
  image: stroked(Image),
  svg: stroked(PenTool),
  audio: stroked(AudioLines),
  ebook: stroked(BookOpen),
  archive: stroked(FileArchive),
  font: stroked(Type),
  email: stroked(Mail),
  calendar: stroked(CalendarDays),
  notebook: stroked(NotebookText),
  video: stroked(Film),
  model: stroked(Box),
  paged: stroked(BookCopy),
  cad: stroked(DraftingCompass),
  scene3d: stroked(Box),
  hex: stroked(Binary),
  design: stroked(Palette),
  pdf: '<path d="M7 3h7l5 5v13H7zM14 3v5h5M10 16v-5h2a2 2 0 0 1 0 4h-2"/>',
  open: stroked(FolderOpen),
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  sun: stroked(Sun),
  moon: stroked(Moon),
  ai: stroked(Astroid),
  language: stroked(Languages),
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  install: '<path d="M12 4v10m-4.5-4.5L12 14l4.5-4.5M5 19h14"/>',
  settings: stroked(Settings),
  arrowLeft: '<path d="M19 12H5m7-7-7 7 7 7"/>',
  arrowRight: '<path d="M5 12h14m-7-7 7 7-7 7"/>',
  playing: stroked(Volume2),
  // a paused tab's speaker: Lucide `volume`, which is volume-2 without its waves
  paused: stroked(Volume2.slice(0, 1)),
  list: stroked(List),
  check: stroked(Check),
  cloudCheck: stroked(CloudCheck),
  // the desktop window's own buttons (docs/spec/shell.md, Header, The bar is the title bar)
  minimize: stroked(Minus),
  maximize: stroked(Square),
  restore: stroked(Copy),
  // the dock's Annotate (docs/spec/shell.md, Agent dock, Composer tool buttons)
  annotate: stroked(SquarePen),
}

const strokeIcon = (className: string, attributes: string, body: string) =>
  `<svg class="icon ${className}" ${attributes} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`

export function icon(name: keyof typeof paths, className = ''): string {
  return strokeIcon(className, `data-icon="${name}"`, paths[name])
}

/**
 * A vendored Lucide glyph as `icon` draws it, for a lazy part of the shell that keeps its own
 * glyphs out of the first-open bundle (the AI dock's key and robot tabs).
 */
export function lucideIcon(name: string, node: IconNode, className = ''): string {
  return strokeIcon(className, `data-icon="${name}"`, stroked(node))
}

/** a stroke drawn by hand on hover, in order (`pathLength` 1 for the dash) */
const drawn = (part: string, d: string) =>
  `<path data-icon-part="${part}" pathLength="1" d="${d}"/>`
/** a small sparkle, hidden until its hover motion flashes it */
const sparkle = (part: string, x: number, y: number) =>
  `<path data-icon-part="${part}" opacity="0" d="M${x} ${y - 2}v4M${x - 2} ${y}h4"/>`
/**
 * The icons that move on hover (docs/spec/shell.md, Icon hover motion; the motions are
 * packages/ui/src/icon-motion.css), each drawn as at rest with its moving parts marked.
 */
const moving = {
  // Lucide `languages` (ISC) with each stroke in writing order and direction: the Chinese
  // character's dot, bar, left-falling and right-falling strokes; the A's two sides in one
  // stroke, then its bar
  language:
    drawn('wen-1', 'M7 2h1') +
    drawn('wen-2', 'M2 5h12') +
    drawn('wen-3', 'M12 5l-2 3-6 6') +
    drawn('wen-4', 'm5 8 6 6') +
    drawn('a-1', 'M12 22l5-10 5 10') +
    drawn('a-2', 'M14 18h6'),
  sun: `${stroked(Sun.slice(0, 1))}<g data-icon-part="rays">${stroked(Sun.slice(1))}</g>`,
  moon: `<g data-icon-part="crescent">${stroked(Moon)}</g>${sparkle('star', 18.5, 5)}`,
  ai: `${stroked(Astroid)}${sparkle('sparkle-1', 19.5, 4.5)}${sparkle('sparkle-2', 4.5, 19.5)}`,
  info: paths.info,
  install: '<path data-icon-part="arrow" d="M12 4v10m-4.5-4.5L12 14l4.5-4.5"/><path d="M5 19h14"/>',
  settings: paths.settings,
  // the left-falling stroke, then the right-falling one
  close: drawn('stroke-1', 'M18 6 6 18') + drawn('stroke-2', 'm6 6 12 12'),
  search: paths.search,
  arrowLeft: paths.arrowLeft,
  arrowRight: paths.arrowRight,
} satisfies Partial<Record<keyof typeof paths, string>>

/**
 * An icon that moves when its link or button is hovered or focused: `data-icon-motion` names
 * its motion (`arrowLeft` moves as `arrow-left`), `data-icon` the icon, as `icon` gives it.
 */
export function movingIcon(name: keyof typeof moving, className = ''): string {
  const motion = name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
  return strokeIcon(className, `data-icon="${name}" data-icon-motion="${motion}"`, moving[name])
}

function stroked(node: IconNode): string {
  return node
    .map(([tag, attrs]) => {
      const attributes = Object.entries(attrs)
        .map(([name, value]) => `${name}="${value}"`)
        .join(' ')
      return `<${tag} ${attributes}/>`
    })
    .join('')
}

// White glyphs centred on a rounded square in each editor's colour. Docs,
// Sheets, Slides, Design, Code & Text, Music, Image, SVG, Video, Audio, the viewers and
// Other viewers use vendored Lucide glyphs (ISC, see vendor/lucide/LICENSE); Batch convert's
// is our own (convertArcs). PDF is lettered from Poppins Bold (OFL) outlines,
// the font bundled with Docs.
const strokeGlyph = (node: IconNode) =>
  `<g transform="translate(3.6 3.6) scale(0.7)" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">${stroked(node)}</g>`
/**
 * Batch convert (shell.md, Kind colours): two semicircles of radius 8 about the centre with a
 * gap at each side, the upper one over to the right and pointing down, the lower one back to
 * the left and pointing up, each with its own arrowhead, so it never reads as a reload.
 */
const convertArcs: IconNode = [
  ['path', { d: 'M4.48 9.26a8 8 0 0 1 15.04 0' }],
  ['path', { d: 'm15.9 7.57 3.62 1.69 1.69-3.62' }],
  ['path', { d: 'M19.52 14.74a8 8 0 0 1-15.04 0' }],
  ['path', { d: 'm8.1 16.43-3.62-1.69-1.69 3.62' }],
]
/** the page cards' glyphs by their registry `icon` (shell-registry.ts, homePageCards) */
const pageCardGlyphs: Record<(typeof homePageCards)[number]['icon'], IconNode> = {
  eye: Eye,
  convert: convertArcs,
}
type TileKind = EditorKind | 'web' | 'movie' | HomePageId
const tileGlyphs: Record<TileKind, string> = {
  ...(Object.fromEntries(
    homePageCards.map(({ id, icon }) => [id, strokeGlyph(pageCardGlyphs[icon])]),
  ) as Record<HomePageId, string>),
  web: strokeGlyph(AppWindow),
  // a video document (video.md, 2); the Video viewer's tile is Film
  movie: strokeGlyph(Clapperboard),
  docs: strokeGlyph(FileText),
  sheets: strokeGlyph(Sheet),
  slides: strokeGlyph(Presentation),
  code: strokeGlyph(CodeXml),
  music: strokeGlyph(Music),
  image: strokeGlyph(Image),
  svg: strokeGlyph(PenTool),
  audio: strokeGlyph(AudioLines),
  ebook: strokeGlyph(BookOpen),
  archive: strokeGlyph(FileArchive),
  font: strokeGlyph(Type),
  email: strokeGlyph(Mail),
  calendar: strokeGlyph(CalendarDays),
  notebook: strokeGlyph(NotebookText),
  video: strokeGlyph(Film),
  model: strokeGlyph(Box),
  paged: strokeGlyph(BookCopy),
  cad: strokeGlyph(DraftingCompass),
  scene3d: strokeGlyph(Box),
  hex: strokeGlyph(Binary),
  design: strokeGlyph(Palette),
  pdf: '<path transform="translate(3.5 8.67) scale(0.0095)" fill="currentColor" d="M277 450H171V702H0V0H277Q361 0 419 29Q477 58 506 109Q535 160 535 226Q535 287 507 337.5Q479 388 421 419Q363 450 277 450ZM361 226Q361 184 337 161Q313 138 264 138H171V314H264Q313 314 337 291Q361 268 361 226ZM1245 351Q1245 454 1199.5 534Q1154 614 1070.5 658Q987 702 877 702H614V0H877Q988 0 1071 44Q1154 88 1199.5 167.5Q1245 247 1245 351ZM1071 351Q1071 254 1017 200Q963 146 866 146H785V554H866Q963 554 1017 501Q1071 448 1071 351ZM1788 0V137H1502V285H1716V418H1502V702H1331V0Z"/>',
}

// Design's tile is amber with a white palette (no outline) and four colour dots, one in Design's own
// amber (owner decision, 2026-10-20); the colours are tokens (home.css, .design-tile-*).
const designTile = (className: string) =>
  `<svg class="icon file-tile design design-tile ${className}" viewBox="0 0 24 24" aria-hidden="true"><rect class="design-tile-bg" width="24" height="24" rx="4.8"/><g transform="translate(3.6 3.6) scale(0.7)"><path class="design-tile-line" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"/><circle class="design-tile-dot-1" cx="13.5" cy="6.5" r="1.7"/><circle class="design-tile-dot-2" cx="8.5" cy="7.5" r="1.7"/><circle class="design-tile-dot-3" cx="6.5" cy="12.5" r="1.7"/><circle class="design-tile-dot-4" cx="17.5" cy="10.5" r="1.7"/></g></svg>`

export function fileTile(kind: TileKind, className = ''): string {
  if (kind === 'design') return designTile(className)
  return `<svg class="icon file-tile ${kind} ${className}" viewBox="0 0 24 24" aria-hidden="true"><rect class="file-tile-bg" width="24" height="24" rx="4.8"/>${tileGlyphs[kind]}</svg>`
}

/**
 * The GitHub mark. `moving` (the top bar's link; shell.md, Icon hover motion) adds three copies
 * of the mark, hidden until hovered, which the motion's stylesheet clips to the ears and the
 * tail while it clips them out of the first; at rest the mark is drawn once, unchanged. Each
 * copy turns in a group of its own: WebKit misplaces a clip on an element that turns itself.
 */
export function githubMark(moving = false): string {
  if (!moving)
    return `<svg class="icon" viewBox="-1.5 -1.5 19 19" fill="currentColor" aria-hidden="true"><path d="${markGithub}"/></svg>`
  // the path itself in each copy: a `<use>` of one copy is an address the static pages' link
  // checks refuse, and its fragment breaks under a page's base address
  const parts = ['ear-left', 'ear-right', 'tail']
    .map((part) => `<g data-icon-part="${part}" visibility="hidden"><path d="${markGithub}"/></g>`)
    .join('')
  return `<svg class="icon" data-icon-motion="github" viewBox="-1.5 -1.5 19 19" fill="currentColor" aria-hidden="true"><path data-icon-part="body" d="${markGithub}"/>${parts}</svg>`
}
