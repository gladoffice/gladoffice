// SPDX-License-Identifier: Apache-2.0
import type { EditorKind } from '@gladoffice/platform'
import { CodeXml, FileText, Presentation, Sheet, type IconNode } from './vendor/lucide/icons'

const paths: Record<
  EditorKind | 'open' | 'home' | 'close' | 'save' | 'sun' | 'settings' | 'download' | 'search',
  string
> = {
  docs: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 12h6M10 16h6"/>',
  sheets:
    '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M10 4v16M4 15h16M15 10v10"/>',
  slides:
    '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v4M8 21h8M7 9h4M7 12h7"/>',
  markdown:
    '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M5 15V9l3 3 3-3v6M17 9v6m-2-2 2 2 2-2"/>',
  html: '<path d="m8 7-5 5 5 5m8-10 5 5-5 5m-3-13-2 16"/>',
  pdf: '<path d="M7 3h7l5 5v13H7zM14 3v5h5M10 16v-5h2a2 2 0 0 1 0 4h-2"/>',
  open: '<path d="M3 7V5a1 1 0 0 1 1-1h6l2 3h8a1 1 0 0 1 1 1v2M3 10h18l-3 10H4z"/>',
  home: '<path d="m3 10 9-7 9 7M5 9v12h5v-7h4v7h5V9"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  save: '<path d="M4 3h13l4 4v14H3V3zM7 3v6h9V3M7 21v-8h10v8"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2"/>',
  settings:
    '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v6h16v-6"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',
}

export function icon(name: keyof typeof paths, className = ''): string {
  return `<svg class="icon ${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`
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
// Sheets, Slides and HTML use vendored Lucide glyphs (ISC, see
// vendor/lucide/LICENSE). Markdown is the public-domain (CC0) Markdown mark. PDF is
// lettered from Poppins Bold (OFL) outlines, the font bundled with Docs.
const strokeGlyph = (node: IconNode) =>
  `<g transform="translate(4.6 4.6) scale(0.616)" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">${stroked(node)}</g>`
const tileGlyphs: Record<EditorKind, string> = {
  docs: strokeGlyph(FileText),
  sheets: strokeGlyph(Sheet),
  slides: strokeGlyph(Presentation),
  html: strokeGlyph(CodeXml),
  markdown:
    '<path transform="translate(1.25 5.6) scale(0.1)" fill="currentColor" d="M30 98V30h20l20 25 20-25h20v68H90V59L70 84 50 59v39zm125 0l-30-33h20V30h20v35h20z"/>',
  pdf: '<path transform="translate(4.5 9.05) scale(0.00839)" fill="currentColor" d="M277 450H171V702H0V0H277Q361 0 419 29Q477 58 506 109Q535 160 535 226Q535 287 507 337.5Q479 388 421 419Q363 450 277 450ZM361 226Q361 184 337 161Q313 138 264 138H171V314H264Q313 314 337 291Q361 268 361 226ZM1245 351Q1245 454 1199.5 534Q1154 614 1070.5 658Q987 702 877 702H614V0H877Q988 0 1071 44Q1154 88 1199.5 167.5Q1245 247 1245 351ZM1071 351Q1071 254 1017 200Q963 146 866 146H785V554H866Q963 554 1017 501Q1071 448 1071 351ZM1788 0V137H1502V285H1716V418H1502V702H1331V0Z"/>',
}

export function fileTile(kind: EditorKind, className = ''): string {
  return `<svg class="icon file-tile ${kind} ${className}" viewBox="0 0 24 24" aria-hidden="true"><rect class="file-tile-bg" width="24" height="24" rx="4.8"/>${tileGlyphs[kind]}</svg>`
}
