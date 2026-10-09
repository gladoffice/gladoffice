// SPDX-License-Identifier: Apache-2.0
import type { EditorKind } from '@gladoffice/platform'
import { markGithub } from './vendor/octicons/mark-github'
import {
  AppWindow,
  Astroid,
  CodeXml,
  FileText,
  FolderOpen,
  Languages,
  Palette,
  Moon,
  Presentation,
  Sheet,
  Sun,
  type IconNode,
} from './vendor/lucide/icons'

const paths: Record<
  EditorKind | 'open' | 'close' | 'sun' | 'moon' | 'ai' | 'search' | 'language' | 'info',
  string
> = {
  docs: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 12h6M10 16h6"/>',
  sheets:
    '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M10 4v16M4 15h16M15 10v10"/>',
  slides:
    '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v4M8 21h8M7 9h4M7 12h7"/>',
  code: '<path d="m8 7-5 5 5 5m8-10 5 5-5 5m-3-13-2 16"/>',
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
}

export function icon(name: keyof typeof paths, className = ''): string {
  return `<svg class="icon ${className}" data-icon="${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`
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
// Sheets, Slides, Design and Code & Text use vendored Lucide glyphs (ISC, see
// vendor/lucide/LICENSE). PDF is lettered from Poppins Bold (OFL) outlines,
// the font bundled with Docs.
const strokeGlyph = (node: IconNode) =>
  `<g transform="translate(3.6 3.6) scale(0.7)" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">${stroked(node)}</g>`
const tileGlyphs: Record<EditorKind | 'web', string> = {
  web: strokeGlyph(AppWindow),
  docs: strokeGlyph(FileText),
  sheets: strokeGlyph(Sheet),
  slides: strokeGlyph(Presentation),
  code: strokeGlyph(CodeXml),
  design: strokeGlyph(Palette),
  pdf: '<path transform="translate(3.5 8.67) scale(0.0095)" fill="currentColor" d="M277 450H171V702H0V0H277Q361 0 419 29Q477 58 506 109Q535 160 535 226Q535 287 507 337.5Q479 388 421 419Q363 450 277 450ZM361 226Q361 184 337 161Q313 138 264 138H171V314H264Q313 314 337 291Q361 268 361 226ZM1245 351Q1245 454 1199.5 534Q1154 614 1070.5 658Q987 702 877 702H614V0H877Q988 0 1071 44Q1154 88 1199.5 167.5Q1245 247 1245 351ZM1071 351Q1071 254 1017 200Q963 146 866 146H785V554H866Q963 554 1017 501Q1071 448 1071 351ZM1788 0V137H1502V285H1716V418H1502V702H1331V0Z"/>',
}

export function fileTile(kind: EditorKind | 'web', className = ''): string {
  return `<svg class="icon file-tile ${kind} ${className}" viewBox="0 0 24 24" aria-hidden="true"><rect class="file-tile-bg" width="24" height="24" rx="4.8"/>${tileGlyphs[kind]}</svg>`
}

export function githubMark(): string {
  return `<svg class="icon" viewBox="-1.5 -1.5 19 19" fill="currentColor" aria-hidden="true"><path d="${markGithub}"/></svg>`
}
