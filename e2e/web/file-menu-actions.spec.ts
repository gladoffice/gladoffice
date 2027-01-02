// SPDX-License-Identifier: Apache-2.0
// Every File-menu entry of every editor and viewer does what its spec says
// (docs/spec/quality.md, File-menu actions): a download with the right name and bytes, the
// right dialog whose confirm button produces the file, a new tab, the file picker, or Print.
// The entries are read from the menu itself at run time, so an entry, a Save As type or an
// Export design format without a case below fails the suite.
import { expect, test, type Download, type Frame, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { strFromU8, unzipSync, zipSync } from 'fflate'
import { writeEpub } from '../../packages/ebook/src/epub-write'
import { sampleBook } from '../../packages/ebook/tests/fixtures'
import {
  dropFile,
  editor,
  fallbackFileApis,
  feature3d,
  menuEntries as typeEntries,
  pickMenu,
  repoRoot,
} from './helpers'

/**
 * a file the entry writes: its name and its first bytes (hex), any of several, and what
 * else its content must hold (`check`, given the file's bytes)
 */
type File = {
  name: string | RegExp
  magic: string | string[]
  slow?: boolean
  check?: (bytes: Uint8Array) => void
}
type Outcome =
  | ({ download: true; slow?: boolean } & File)
  /** Save As: the shell's type chooser, a case per type (a browser may offer fewer) */
  | { types: Record<string, File & { slow?: boolean }> }
  /** Export design: the dialog's format buttons, a case per format */
  | { exportFormats: Record<string, File & { slow?: boolean }> }
  | { chooser: true }
  | { newTab: RegExp }
  /** the tab reopens the file in another editor: its title names that editor */
  | { reopen: RegExp }
  | { stays: true }
  | { rename: true }
  /** a link to a page of the app */
  | { address: RegExp }
  /** a dialog whose text matches; `confirm` then clicks that button, which may write `file` */
  | { dialog: RegExp; confirm?: RegExp; then?: 'print'; slow?: boolean; file?: File }
  | { print: true }
  /** a panel of the editor, by its selector */
  | { panel: string }
  | { status: RegExp }
  | { toggle: true }
  /** shown but not enabled here: a group heading, or nothing to do on a new document */
  | { disabled: string }

type Target = {
  open: { link: RegExp } | { file: () => Promise<[string, Buffer, string]> }
  /** entries by label, a submenu's as "Parent/Child"; optional ones depend on the browser */
  entries: Record<string, Outcome & { optional?: boolean }>
}

const zip = '504b0304'
/** a .glad is a ZIP package (docs/spec/editors/design.md, The .glad file) */
const glad = zip
const pdf = '25504446'
const png = '89504e47'
/** an OLE compound file: .doc, .xls */
const ole = 'd0cf11e0'
const html = ['3c21', '3c68']

const artboardShared: Target['entries'] = {
  New: { newTab: /^Untitled/ },
  'New from template…': { dialog: /CATEGORIES/ },
  'Open…': { chooser: true },
  Save: { download: true, name: /\.glad$/, magic: glad },
  // Save As asks the type and whether to embed fonts (font-embedding.md)
  'Save As…': { types: { glad: { name: /\.glad$/, magic: glad } } },
  'Rename…': { rename: true },
  'Version history…': { dialog: /^Version history/ },
  'Print…': { dialog: /^Print/, confirm: /^Print$/, then: 'print', slow: true },
  // the Info and the fonts the file embeds (docs/spec/document-info.md)
  'Document properties…': { dialog: /^Document properties/ },
}
const artboardFormats = (stem: string): Record<string, File & { slow?: boolean }> => ({
  PowerPoint: { name: `${stem}.pptx`, magic: zip, slow: true },
  'Handouts (Word)': { name: `${stem}-handouts.docx`, magic: zip, slow: true },
  Word: { name: `${stem}.docx`, magic: zip, slow: true },
  PNG: { name: `${stem}.png`, magic: png, slow: true },
  JPG: { name: `${stem}.jpg`, magic: 'ffd8ff', slow: true },
  PDF: { name: `${stem}.pdf`, magic: pdf, slow: true },
  SVG: { name: `${stem}.svg`, magic: '3c73', slow: true },
  HTML: { name: new RegExp(`^${stem}(\\.html|-html\\.zip)$`), magic: [...html, zip], slow: true },
  Video: { name: new RegExp(`^${stem}\\.(mp4|webm)$`), magic: ['0000', '1a45dfa3'], slow: true },
  'Animated GIF': { name: `${stem}.gif`, magic: '47494638', slow: true },
  // a HyperFrames composition (docs/spec/video.md, 5): decks and designs only
  'HyperFrames (HTML)': {
    name: `${stem}-hyperframes.zip`,
    magic: zip,
    slow: true,
    check: hyperFramesZip,
  },
  'Project file': { name: `${stem}.glad`, magic: glad },
})

/**
 * An Astro project as the spec lays it out (editors/website-app.md, Export › Astro project):
 * package.json with astro as the only dependency and the dev/build/preview scripts, the
 * config, and a page per page file under src/pages.
 */
function astroZip(bytes: Uint8Array) {
  const files = unzipSync(bytes)
  const paths = Object.keys(files)
  expect(paths).toContain('astro.config.mjs')
  expect(paths).toContain('src/pages/index.astro')
  const pkg = JSON.parse(new TextDecoder().decode(files['package.json']!)) as {
    dependencies: Record<string, string>
    scripts: Record<string, string>
  }
  expect(Object.keys(pkg.dependencies)).toEqual(['astro'])
  expect(Object.keys(pkg.scripts).sort()).toEqual(['build', 'dev', 'preview'])
}

/** A Hugo project (editors/website-app.md, Hugo project): its settings and the page's layout. */
function hugoZip(bytes: Uint8Array) {
  const paths = Object.keys(unzipSync(bytes))
  expect(paths).toContain('hugo.toml')
  expect(paths).toContain('layouts/page-index.html')
}

/**
 * A HyperFrames zip as the writer guarantees it (export/hyperframes/write.ts): `index.html`
 * with the root composition and a clip per scene, no script and no remote address, and
 * besides it only captions, media and fonts.
 */
function hyperFramesZip(bytes: Uint8Array) {
  const files = unzipSync(bytes)
  const paths = Object.keys(files)
  expect(paths).toContain('index.html')
  for (const path of paths)
    expect(path, 'a file of the composition').toMatch(
      /^(index\.html|captions\.vtt|media\/.+|fonts\/.+)$/,
    )
  const html = strFromU8(files['index.html']!)
  expect(html).toMatch(
    /<div id="root" data-composition-id="gladoffice" data-start="0" data-duration="\d/,
  )
  expect(html).toMatch(/class="clip scene" data-composition-id="[^"]+"/)
  expect(html).not.toMatch(/<script/i)
  expect(html).not.toMatch(/(src|href)="https?:/)
  // every media file the composition names is in the zip
  for (const [, path] of html.matchAll(/(?:src|href)="((?:media|fonts)\/[^"]+)"/g))
    expect(paths, `${path} is in the zip`).toContain(path)
}

const viewer = (
  file: () => Promise<[string, Buffer, string]>,
  types: Record<string, File & { slow?: boolean }>,
  more = {},
): Target => ({
  open: { file },
  entries: { 'Open…': { chooser: true }, 'Save As…': { types }, ...more },
})

const tar = () => {
  const content = new TextEncoder().encode('hello\n')
  return Buffer.from(zipSync({ 'notes/a.txt': content }))
}

const targets: Record<string, Target> = {
  docs: {
    open: { link: /: New Doc$/ },
    entries: {
      New: { newTab: /^Untitled document/ },
      'Open…': { chooser: true },
      Save: { download: true, name: 'Untitled.docx', magic: zip },
      'Save As…': {
        types: {
          docx: { name: 'Untitled.docx', magic: zip },
          docm: { name: 'Untitled.docm', magic: zip },
          dotx: { name: 'Untitled.dotx', magic: zip },
          dotm: { name: 'Untitled.dotm', magic: zip },
          // the converter's formats, offered while it can write them here (docs-format-entry.md)
          doc: { name: 'Untitled.doc', magic: ole, slow: true },
          odt: { name: 'Untitled.odt', magic: zip, slow: true },
          rtf: { name: 'Untitled.rtf', magic: '7b5c727466', slow: true },
          txt: { name: 'Untitled.txt', magic: '' },
          md: { name: 'Untitled.md', magic: '' },
          html: { name: 'Untitled.html', magic: html },
          // the git-friendly Word format (gladdoc.md)
          gladdoc: { name: 'Untitled.gladdoc', magic: zip },
        },
      },
      'Rename…': { rename: true },
      'Version history…': { dialog: /^Version history/ },
      'Document properties…': { dialog: /^Document properties/ },
      // docs-mail-merge.spec.ts fills it (docs/spec/cli-merge.md, In Docs)
      'Mail merge…': { dialog: /^Mail merge/ },
      // site-content.spec.ts publishes one (docs/spec/site-content.md, 12)
      'Publish as article…': { address: /#\/content$/ },
      Print: { dialog: /^Print/, confirm: /^Print$/, then: 'print' },
      'Export PDF': { download: true, name: 'Untitled.pdf', magic: pdf, slow: true },
      'Export Pages as Images…': {
        download: true,
        // a one-page document writes the PNG itself (docs-pdf-export.md)
        name: /^Untitled(-\d+)?\.png$|^Untitled-pages\.zip$/,
        magic: [png, zip],
        slow: true,
      },
      // How much of each font first (font-embedding.md, 7)
      'Export/HTML (single file)': {
        dialog: /^Export HTML/,
        confirm: /^Export$/,
        file: { name: 'Untitled.html', magic: html },
      },
      'Export/HTML (website folder .zip)': {
        dialog: /^Export HTML/,
        confirm: /^Export$/,
        file: { name: /^Untitled.*\.zip$/, magic: zip },
      },
      'Export/EPUB (.epub)': { download: true, name: 'Untitled.epub', magic: zip, slow: true },
      Preferences: { dialog: /^Preferences/ },
    },
  },
  sheets: {
    open: { link: /: New Sheet$/ },
    entries: {
      New: { newTab: /^Untitled spreadsheet/ },
      'Open…': { chooser: true },
      Save: { disabled: 'a new workbook has nothing to save until it changes' },
      'Save As…': {
        types: {
          xlsx: { name: 'Untitled spreadsheet.xlsx', magic: zip },
          json: { name: 'Untitled spreadsheet.json', magic: '5b' },
          // the active sheet as text, UTF-8 with a byte-order mark like Export CSV/TSV
          csv: { name: 'Untitled spreadsheet.csv', magic: 'efbbbf' },
          tsv: { name: 'Untitled spreadsheet.tsv', magic: 'efbbbf' },
          // the converter's formats, offered while it can write them here
          xls: { name: 'Untitled spreadsheet.xls', magic: ole, slow: true },
          ods: { name: 'Untitled spreadsheet.ods', magic: zip, slow: true },
          // the git-friendly Excel format (gladsheet.md)
          gladsheet: { name: 'Untitled spreadsheet.gladsheet', magic: zip },
        },
      },
      'Rename…': { rename: true },
      'Version history…': { dialog: /^Version history/ },
      'Document properties…': { dialog: /^Document properties/ },
      'Export PDF…': { download: true, name: 'Untitled spreadsheet.pdf', magic: pdf, slow: true },
      'Export CSV…': {
        download: true,
        name: 'Untitled spreadsheet.csv',
        magic: 'efbbbf',
        slow: true,
      },
      'Export TSV…': {
        download: true,
        name: 'Untitled spreadsheet.tsv',
        magic: 'efbbbf',
        slow: true,
      },
      'Export HTML…': {
        download: true,
        name: 'Untitled spreadsheet.html',
        magic: html,
        slow: true,
      },
      'Print…': { print: true },
    },
  },
  slides: {
    open: { link: /: New Slides$/ },
    entries: {
      ...artboardShared,
      'Export design': {
        exportFormats: {
          ...artboardFormats('Untitled presentation'),
          // decks and video documents (docs/spec/video.md, 13)
          'Remotion project (.zip)': {
            name: 'Untitled presentation-remotion.zip',
            magic: zip,
            slow: true,
          },
        },
      },
      'Resize design': { dialog: /^Resize design/ },
      'Check design': { panel: '[data-check-panel]' },
      // decks only (docs/spec/document-accessibility.md, Part D)
      'Check accessibility': { panel: '[data-accessibility-panel]' },
      'Bulk create': { dialog: /^Bulk create/ },
      'Save as template': { status: /Saved as a template/ },
      // picks a .glad deck (editors/design-slides-more.md, Open template file…)
      'Open template file…': { chooser: true },
    },
  },
  design: {
    open: { link: /: New Design$/ },
    entries: {
      ...artboardShared,
      'Export design': { exportFormats: artboardFormats('Untitled design') },
      'Resize design': { dialog: /^Resize design/ },
      'Check design': { panel: '[data-check-panel]' },
      'Bulk create': { dialog: /^Bulk create/ },
    },
  },
  website: {
    open: { link: /: New Website$/ },
    entries: {
      ...artboardShared,
      'Export design': {
        exportFormats: {
          ...artboardFormats('Untitled website'),
          // websites and apps (docs/spec/editors/website-app.md, Export › Astro project)
          'Astro project (.zip)': {
            name: 'Untitled website-astro.zip',
            magic: zip,
            slow: true,
            check: astroZip,
          },
          'Hugo project (.zip)': {
            name: 'Untitled website-hugo.zip',
            magic: zip,
            slow: true,
            check: hugoZip,
          },
        },
      },
      // websites only: the content manager in Home's place (docs/spec/site-content.md, 1)
      'Connect a website…': { address: /#\/content$/ },
      // website documents only (docs/spec/editors/website-app.md, Website settings)
      'Website settings…': { dialog: /^Website settings/ },
    },
  },
  pdf: {
    open: { link: /: New PDF$/ },
    entries: {
      New: { newTab: /^Untitled PDF/ },
      'Open…': { chooser: true },
      Save: { download: true, name: 'Untitled.pdf', magic: pdf },
      'Save As…': { download: true, name: 'Untitled.pdf', magic: pdf },
      'Rename…': { rename: true },
      'Version history…': { dialog: /^Version history/ },
      'Print…': { dialog: /^Print/, confirm: /^Print…$/, then: 'print', slow: true },
      'Properties…': { dialog: /^Document properties/ },
      'CJK glyph forms': { dialog: /^CJK glyph forms/ },
    },
  },
  code: {
    open: { link: /: New Text$/ },
    entries: {
      New: { newTab: /^Untitled text/ },
      'Open…': { chooser: true },
      // a new document shows no Open with (shell.md, New and Open with)
      'Open with/Code & Text': { stays: true, optional: true },
      'Open with/Document': { reopen: /— Document$/, optional: true },
      Save: { download: true, name: 'Untitled.txt', magic: '' },
      'Save As…': { download: true, name: 'Untitled.txt', magic: '' },
      'Rename…': { rename: true },
      'Version history…': { dialog: /^Version history/ },
      'Print…': { print: true },
    },
  },
  music: {
    open: { link: /: New Score$/ },
    entries: {
      New: { newTab: /^Untitled song/ },
      'Open…': { chooser: true },
      Save: { download: true, name: 'Untitled song.gladmusic', magic: '7b' },
      'Save As…': { download: true, name: 'Untitled song.gladmusic', magic: '7b' },
      'Rename…': { rename: true },
      'Version history…': { dialog: /^Version history/ },
      'Import…': { chooser: true },
      'Add reference audio…': { chooser: true },
      'Export/MusicXML…': {
        download: true,
        name: 'Untitled song.musicxml',
        magic: '3c3f786d6c',
        slow: true,
      },
      'Export/MIDI…': { download: true, name: 'Untitled song.mid', magic: '4d546864', slow: true },
      'Export/ABC…': { download: true, name: 'Untitled song.abc', magic: '583a', slow: true },
      'Export/WAV (16-bit)…': {
        download: true,
        name: 'Untitled song.wav',
        magic: '52494646',
        slow: true,
      },
      'Export/WAV (24-bit)…': {
        download: true,
        name: 'Untitled song.wav',
        magic: '52494646',
        slow: true,
      },
      'Export/MP3…': {
        download: true,
        name: 'Untitled song.mp3',
        magic: ['fffb', 'fff3', '4944'],
        slow: true,
        optional: true,
      },
      'Export/Ogg (Opus)…': {
        download: true,
        name: 'Untitled song.ogg',
        magic: '4f676753',
        slow: true,
        optional: true,
      },
      'Export/M4A (AAC)…': {
        download: true,
        name: 'Untitled song.m4a',
        magic: '0000',
        slow: true,
        optional: true,
      },
      'Export/FLAC (lossless)…': {
        download: true,
        name: 'Untitled song.flac',
        magic: '664c6143',
        slow: true,
        optional: true,
      },
      // music-stems.spec.ts reads the files (docs/spec/music/interchange.md, Stems)
      'Export/Stems, one file per track…': {
        dialog: /^Export stems/,
        confirm: /^Export$/,
        file: { name: 'Untitled song-stems.zip', magic: zip },
      },
      'Export/PDF score…': { download: true, name: 'Untitled song.pdf', magic: pdf, slow: true },
      'Export/Score image (SVG)…': {
        download: true,
        name: 'Untitled song.svg',
        magic: '3c',
        slow: true,
      },
      'Export/Score image (PNG)…': {
        download: true,
        name: 'Untitled song.png',
        magic: png,
        slow: true,
      },
      'Export/Score exports include accompaniment': { toggle: true },
      'Open the example song': { newTab: /^Canon in D/ },
      'Music library…': { dialog: /^Music library/ },
    },
  },
  image: {
    open: { link: /: New Image$/ },
    entries: {
      New: { newTab: /^Untitled image/ },
      // it opens the shared image library at #/image-lib, not a new tab (docs/spec/libraries.md, 2)
      'New from image library…': { dialog: /^Image library/ },
      'Open…': { chooser: true },
      Save: { download: true, name: 'Untitled.png', magic: png },
      'Save As…': {
        types: {
          png: { name: 'Untitled.png', magic: png },
          jpeg: { name: 'Untitled.jpg', magic: 'ffd8ff' },
          webp: { name: 'Untitled.webp', magic: '52494646' },
          avif: { name: 'Untitled.avif', magic: '000000' },
          tiff: { name: 'Untitled.tif', magic: ['4d4d002a', '49492a00'] },
          psd: { name: 'Untitled.psd', magic: '38425053' },
          gif: { name: 'Untitled.gif', magic: '47494638' },
          tga: { name: 'Untitled.tga', magic: '' },
          bmp: { name: 'Untitled.bmp', magic: '424d' },
          ico: { name: 'Untitled.ico', magic: '00000100' },
          // the layered picture, a ZIP (docs/format/README.md)
          gladimage: { name: 'Untitled.gladimage', magic: zip },
        },
      },
      'Rename…': { rename: true },
      'Version history…': { dialog: /^Version history/ },
      'Export layers as images…': {
        download: true,
        name: 'Untitled-frames.zip',
        magic: zip,
        slow: true,
      },
      'Batch convert…': { dialog: /^Batch convert/ },
    },
  },
  audio: {
    open: { link: /: New Audio$/ },
    entries: {
      New: { newTab: /^Untitled audio/ },
      'Open…': { chooser: true },
      Save: { download: true, name: 'Untitled.wav', magic: '52494646' },
      'Save As…': {
        types: {
          wav: { name: 'Untitled.wav', magic: '52494646' },
          wav24: { name: 'Untitled.wav', magic: '52494646' },
          flac: { name: 'Untitled.flac', magic: '664c6143' },
          flac24: { name: 'Untitled.flac', magic: '664c6143' },
          mp3: { name: 'Untitled.mp3', magic: ['fffb', 'fff3', '4944'] },
          m4a: { name: 'Untitled.m4a', magic: '0000' },
          ogg: { name: 'Untitled.ogg', magic: '4f676753' },
          // the project, a ZIP (audio.md, Project file; docs/format/gladaudio.md); listed
          // last, so its switching the tab to the project changes no other case
          gladaudio: { name: 'Untitled.gladaudio', magic: zip },
        },
      },
      'Rename…': { rename: true },
      'Version history…': { dialog: /^Version history/ },
    },
  },
  ebook: viewer(
    async () => ['book.epub', Buffer.from(writeEpub(sampleBook())), 'application/epub+zip'],
    {
      epub: { name: 'book.epub', magic: zip },
      azw3: { name: 'book.azw3', magic: '' },
      pdf: { name: 'book.pdf', magic: pdf, slow: true },
      docx: { name: 'book.docx', magic: zip },
    },
  ),
  archive: viewer(async () => ['notes.zip', tar(), 'application/zip'], {
    zip: { name: 'notes.zip', magic: zip },
  }),
  font: viewer(
    async () => [
      'KaTeX_Main-Regular.ttf',
      await readFile(resolve(repoRoot, 'node_modules/katex/dist/fonts/KaTeX_Main-Regular.ttf')),
      'font/ttf',
    ],
    {
      ttf: { name: 'KaTeX_Main-Regular.ttf', magic: '00010000' },
      woff2: { name: 'KaTeX_Main-Regular.woff2', magic: '774f4632' },
    },
  ),
  email: viewer(
    async () => [
      'mail.eml',
      Buffer.from(
        'From: A <a@example.com>\r\nTo: B <b@example.com>\r\nSubject: Hello\r\n' +
          'Date: Mon, 2 Nov 2026 10:00:00 +0000\r\nContent-Type: text/plain\r\n\r\nHi there\r\n',
      ),
      'message/rfc822',
    ],
    { pdf: { name: 'mail.pdf', magic: pdf }, eml: { name: 'mail.eml', magic: '46726f6d' } },
  ),
  calendar: viewer(
    async () => [
      'cal.ics',
      Buffer.from(
        'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//t//t//EN\r\nBEGIN:VEVENT\r\nUID:1\r\n' +
          'DTSTAMP:20261101T000000Z\r\nDTSTART:20261102T100000Z\r\nDTEND:20261102T110000Z\r\n' +
          'SUMMARY:Meet\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n',
      ),
      'text/calendar',
    ],
    { csv: { name: 'cal.csv', magic: 'efbbbf' }, xlsx: { name: 'cal.xlsx', magic: zip } },
  ),
  notebook: viewer(
    async () => [
      'nb.ipynb',
      Buffer.from(
        JSON.stringify({
          nbformat: 4,
          nbformat_minor: 5,
          metadata: {},
          cells: [
            { cell_type: 'markdown', metadata: {}, source: ['# Title'] },
            {
              cell_type: 'code',
              metadata: {},
              execution_count: 1,
              source: ['print(1)'],
              outputs: [],
            },
          ],
        }),
      ),
      'application/x-ipynb+json',
    ],
    {
      html: { name: 'nb.html', magic: html },
      pdf: { name: 'nb.pdf', magic: pdf, slow: true },
      py: { name: 'nb.py', magic: '' },
    },
  ),
  video: viewer(
    async () => [
      'clip.webm',
      await readFile(resolve(repoRoot, 'fixtures/generated/clip.webm')),
      'video/webm',
    ],
    {
      webm: { name: 'clip.webm', magic: '1a45dfa3', slow: true },
      mp4: { name: 'clip.mp4', magic: '0000', slow: true },
      gif: { name: 'clip.gif', magic: '47494638', slow: true },
    },
    { 'Open with/Video': { stays: true }, 'Open with/Audio': { reopen: /— Audio$/ } },
  ),
  model: viewer(
    async () => [
      'box.stl',
      Buffer.from(
        'solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\n' +
          'endloop\nendfacet\nendsolid t\n',
      ),
      'model/stl',
    ],
    {
      glb: { name: 'box.glb', magic: '676c5446' },
      obj: { name: 'box.obj', magic: '' },
      stl: { name: 'box.stl', magic: '' },
    },
    // the viewer shows it; Open with › 3D reopens it in the 3D editor (scene3d.md); with 3D
    // off the viewer is a model's only editor: no Open with (scene3d.md, Feature switch)
    feature3d ? { 'Open with/3D Model': { stays: true }, 'Open with/3D': { reopen: /— 3D$/ } } : {},
  ),
  // an unknown file: the hex viewer edits and saves it, with no Save As (viewers.md, Hex)
  hex: {
    open: {
      file: async () => [
        'blob.bin',
        Buffer.from(Array.from({ length: 300 }, (_, i) => (i * 37) & 255)),
        'application/octet-stream',
      ],
    },
    entries: {
      'Open…': { chooser: true },
      Save: { download: true, name: 'blob.bin', magic: '00254a6f' },
      'Save As…': { download: true, name: 'blob.bin', magic: '00254a6f' },
      'Rename…': { rename: true },
      'Version history…': { dialog: /^Version history/ },
    },
  },
}

// ---- the editor under test -------------------------------------------------------------

type Session = {
  page: Page
  frame: Frame
  kind: string | null
  errors: string[]
  downloads: Download[]
  /** when each download arrived (ms since the epoch) */
  downloadedAt: number[]
  choosers: number
}

const DIALOGS =
  '[role=dialog]:visible, [role=alertdialog]:visible, dialog[open]:visible, [data-pe-dialog]:visible'

async function fileFrame(page: Page): Promise<Frame> {
  const deadline = Date.now() + 120_000
  while (Date.now() < deadline) {
    for (const frame of page.frames()) {
      const trigger = frame.locator(
        '.editor-panel:not([hidden]) .gladoffice-file-menu-trigger, body:not(:has(.editor-panel)) .gladoffice-file-menu-trigger',
      )
      if (
        await trigger
          .first()
          .isVisible()
          .catch(() => false)
      )
        return frame
    }
    await page.waitForTimeout(250)
  }
  throw new Error('no File menu')
}

const trigger = (frame: Frame) => frame.locator('.gladoffice-file-menu-trigger').first()
const activeTitle = (page: Page) => page.locator('.tab[aria-selected="true"]').getAttribute('title')
const editorKind = (page: Page) =>
  page
    .locator('.editor-panel:not([hidden]) [data-editor-kind]')
    .first()
    .getAttribute('data-editor-kind', { timeout: 10_000 })
    .catch(() => null)

async function openSession(page: Page, target: Target): Promise<Session> {
  // no step waits forever: a stuck click fails that entry, not the whole run
  page.setDefaultTimeout(60_000)
  const s: Session = {
    page,
    frame: page.mainFrame(),
    kind: null,
    errors: [],
    downloads: [],
    downloadedAt: [],
    choosers: 0,
  }
  page.on('pageerror', (e) => s.errors.push(e.message))
  page.on('download', (d) => {
    s.downloads.push(d)
    s.downloadedAt.push(Date.now())
  })
  page.on('filechooser', (c) => {
    s.choosers++
    void c.setFiles([]).catch(() => {})
  })
  await fallbackFileApis(page)
  // the folder forms (.glad, .gladdoc, .gladsheet) open the browser's folder picker, which
  // no test can answer; Save As offers them only where folders can be written, and
  // glad-folder.spec.ts covers them
  await page.addInitScript(() =>
    Object.defineProperty(window, 'showDirectoryPicker', { value: undefined, configurable: true }),
  )
  // Print opens the browser's dialog; count the calls instead, in every frame
  await page.addInitScript(() => {
    window.print = () => {
      const top = window.top as unknown as { __prints?: number; __printAt?: number }
      top.__prints = (top.__prints ?? 0) + 1
      top.__printAt = Date.now()
    }
  })
  await page.goto('/')
  if ('link' in target.open) await page.getByRole('link', { name: target.open.link }).click()
  else {
    const [name, bytes, type] = await target.open.file()
    await dropFile(page, name, bytes, type)
  }
  s.frame = await fileFrame(page)
  await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveAttribute('title', /Opening…/)
  s.kind = await editorKind(page)
  return s
}

/** the session can run the next entry: one tab, the same editor, nothing open over it */
async function usable(s: Session): Promise<boolean> {
  for (let i = 0; i < 2; i++) await s.page.keyboard.press('Escape')
  if ((await s.page.locator('.tab').count()) !== 1) return false
  if ((await editorKind(s.page)) !== s.kind) return false
  if (await dialogs(s.page).then((d) => d.length)) return false
  s.frame = await fileFrame(s.page).catch(() => s.frame)
  return trigger(s.frame).isVisible()
}

async function dialogs(page: Page): Promise<Locator[]> {
  const found: Locator[] = []
  for (const frame of page.frames()) {
    const all = frame.locator(DIALOGS)
    const n = await all.count().catch(() => 0)
    for (let i = 0; i < n; i++) found.push(all.nth(i))
  }
  return found
}

/** a dialog whose accessible name (aria-label) or visible text matches: a gallery-frame
 *  dialog (gallery-frame.md) starts its text with the category rail, and its heading,
 *  the command's name, is its aria-label */
async function dialogMatching(page: Page, text: RegExp): Promise<Locator> {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    for (const d of await dialogs(page)) {
      const label = ((await d.getAttribute('aria-label').catch(() => '')) ?? '').trim()
      if (label && text.test(label)) return d
      if (text.test(((await d.innerText().catch(() => '')) ?? '').trim())) return d
    }
    await page.waitForTimeout(250)
  }
  throw new Error(`no dialog matching ${text}`)
}

const labelOf = async (item: Locator) =>
  ((await item.locator('.gladoffice-file-menu-label').textContent()) ?? '').replace('✓', '').trim()

/** the entries the menu shows now, a submenu's as "Parent/Child", with their state */
async function menuEntries(s: Session): Promise<Map<string, boolean>> {
  const entries = new Map<string, boolean>()
  await trigger(s.frame).click()
  const items = s.frame
    .locator('.gladoffice-file-menu-panel[role=menu]')
    .first()
    .locator('[role^=menuitem]')
  await expect(items.first()).toBeVisible()
  // the entries that need the document, a submenu's among them, are off until it is there
  for (const parent of await items.and(s.frame.locator('[aria-haspopup=menu]')).all())
    await expect(parent).toBeEnabled()
  for (let i = 0; i < (await items.count()); i++) {
    const item = items.nth(i)
    const label = await labelOf(item)
    if ((await item.getAttribute('aria-haspopup')) === 'menu' && !(await item.isDisabled())) {
      await openSubmenu(s.frame, item)
      const children = s.frame
        .locator('.gladoffice-file-menu-panel[role=menu]')
        .nth(1)
        .locator('[role^=menuitem]')
      await expect(children.first()).toBeVisible()
      for (let j = 0; j < (await children.count()); j++)
        entries.set(
          `${label}/${await labelOf(children.nth(j))}`,
          !(await children.nth(j).isDisabled()),
        )
      await s.page.keyboard.press('Escape')
    } else entries.set(label, !(await item.isDisabled()))
  }
  await s.page.keyboard.press('Escape')
  await expect(s.frame.locator('.gladoffice-file-menu-panel[role=menu]')).toHaveCount(0)
  return entries
}

async function choose(s: Session, path: string) {
  const [parent, child] = path.split('/') as [string, string | undefined]
  await trigger(s.frame).click()
  const panels = s.frame.locator('.gladoffice-file-menu-panel[role=menu]')
  const byLabel = (panel: Locator, label: string) =>
    panel.locator('[role^=menuitem]').filter({
      has: s.frame.locator('.gladoffice-file-menu-label', {
        hasText: new RegExp(`^✓?${escape(label)}$`),
      }),
    })
  const top = byLabel(panels.first(), parent)
  if (path === 'New' && s.kind === 'docs') {
    await expect(top).not.toContainText(/Ctrl|⌘/)
    await expect(panels.first().getByRole('menuitem', { name: /^New from template/ })).toHaveCount(
      0,
    )
  }
  if (!child) return top.click()
  await openSubmenu(s.frame, top)
  await byLabel(panels.nth(1), child).click()
}

/** hovering opens a submenu; a click opens it where hovering does not */
async function openSubmenu(frame: Frame, item: Locator) {
  await item.hover()
  const panels = frame.locator('.gladoffice-file-menu-panel[role=menu]')
  if ((await panels.count()) < 2 || (await item.getAttribute('aria-expanded')) !== 'true')
    await item.click()
  await expect(item).toHaveAttribute('aria-expanded', 'true')
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

async function expectFile(s: Session, file: File, timeout: number) {
  await expect
    .poll(() => s.downloads.length, { timeout, message: `a download of ${file.name}` })
    .toBeGreaterThan(0)
  const download = s.downloads[0]!
  expect(await download.failure()).toBeNull()
  const name = download.suggestedFilename()
  if (typeof file.name === 'string') expect(name).toBe(file.name)
  else expect(name).toMatch(file.name)
  const path = await download.path()
  const bytes = await readFile(path)
  const head = bytes.subarray(0, 8).toString('hex')
  const magic = [file.magic].flat()
  expect(
    magic.some((m) => head.startsWith(m)),
    `${name} starts with ${magic.join(' or ')}, not ${head}`,
  ).toBe(true)
  file.check?.(new Uint8Array(bytes))
}

// ---- feedback for long actions (docs/spec/shell.md, Long actions give immediate, visible
// progress): in Chromium with the CPU slowed down 4x, a busy state must be painted after the
// click that starts the work and before its file arrives. Sampled in animation frames, so a
// sample is what a frame showed; order, not wall-clock time, is what is checked.

const BUSY =
  '[aria-busy="true"], [role=progressbar], progress, [role=status], [role=alert], [aria-live]'

async function watchBusy(page: Page) {
  for (const frame of page.frames())
    await frame
      .evaluate((selector) => {
        const w = window as unknown as { __busy: number[]; __busyOn: number }
        const texts = () =>
          new Set(
            [...document.querySelectorAll('[role=status], [role=alert], [aria-live]')].map((e) =>
              e.textContent?.trim(),
            ),
          )
        const before = texts()
        const shown = (el: Element) => {
          const r = el.getBoundingClientRect()
          if (r.width < 1 || r.height < 1) return false
          const style = getComputedStyle(el)
          if (style.visibility === 'hidden' || style.opacity === '0') return false
          const x = r.left + r.width / 2
          const y = r.top + r.height / 2
          if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false
          if (style.pointerEvents === 'none') return true
          // covered by a dialog or a preview is not shown
          const top = document.elementFromPoint(x, y)
          return !!top && (el.contains(top) || top.contains(el))
        }
        w.__busy = []
        w.__busyOn = 1
        const tick = () => {
          if (!w.__busyOn) return
          const busy = [...document.querySelectorAll(selector)].some((el) => {
            if (!shown(el)) return false
            if (el.matches('[aria-busy="true"], [role=progressbar], progress')) return true
            const text = el.textContent?.trim()
            return !!text && !before.has(text)
          })
          if (busy) w.__busy.push(Date.now())
          requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }, BUSY)
      .catch(() => {})
}

async function busySeen(page: Page): Promise<number[]> {
  const seen: number[] = []
  for (const frame of page.frames())
    seen.push(
      ...((await frame
        .evaluate(() => {
          const w = window as unknown as { __busy?: number[]; __busyOn: number }
          w.__busyOn = 0
          return w.__busy ?? []
        })
        .catch(() => [])) as number[]),
    )
  return seen
}

/** runs `start` (the click that starts the work) slowed down, then checks the busy state */
async function slowly(s: Session, start: () => Promise<unknown>, file: File, timeout: number) {
  await slowlyUntil(
    s,
    start,
    async () => {
      await expectFile(s, file, timeout)
      return s.downloadedAt[0]!
    },
    String(file.name),
  )
}

/** runs `start` slowed down; `done` waits for the result and returns when it arrived */
async function slowlyUntil(
  s: Session,
  start: () => Promise<unknown>,
  done: () => Promise<number>,
  what: string,
) {
  const chromium = test.info().project.name === 'chromium'
  const cdp = chromium ? await s.page.context().newCDPSession(s.page) : undefined
  await cdp?.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  try {
    if (chromium) await watchBusy(s.page)
    const clicked = Date.now()
    await start()
    const arrived = await done()
    if (!chromium) return
    const busy = (await busySeen(s.page)).filter((t) => t >= clicked && t < arrived)
    expect(busy.length, `a busy state painted before ${what} arrived`).toBeGreaterThan(0)
  } finally {
    await cdp?.send('Emulation.setCPUThrottlingRate', { rate: 1 }).catch(() => {})
    await cdp?.detach().catch(() => {})
  }
}

/** clicks the entry (and, for a type or format, picks it) and checks what follows */
async function run(s: Session, path: string, outcome: Outcome, choice?: string) {
  const { page } = s
  s.downloads.length = 0
  s.downloadedAt.length = 0
  s.choosers = 0
  await page.evaluate(() => ((window as unknown as { __prints?: number }).__prints = 0))
  const tabs = await page.locator('.tab').count()
  const errors = s.errors.length
  const slowTimeout = 180_000
  if ('download' in outcome && outcome.slow)
    await slowly(s, () => choose(s, path), outcome, slowTimeout)
  else await choose(s, path)
  if ('download' in outcome) {
    if (!outcome.slow) await expectFile(s, outcome, 60_000)
  } else if ('types' in outcome) {
    const chooser = page.locator('#save-format-dialog')
    await pickMenu(chooser, choice!)
    const save = chooser.getByRole('button', { name: 'Save', exact: true })
    // the Image tab asks for the quality of a lossy type first; the Audio tab asks the
    // bitrate of an MP3 or Ogg Opus (docs/spec/audio.md, Formats), the Video viewer a GIF's
    // width and frame rate (viewers.md, Video): OK keeps the one shown
    const quality = page.locator('[data-pe-quality-ok]')
    const bitrate = page.locator('[data-au-bitrate-save]')
    const gifOptions = page.locator('[data-vv-gif-save]')
    const file = outcome.types[choice!]!
    const start = async () => {
      await save.click()
      await Promise.race([
        quality.click({ timeout: 30_000 }).catch(() => {}),
        bitrate.click({ timeout: 30_000 }).catch(() => {}),
        gifOptions.click({ timeout: 30_000 }).catch(() => {}),
        expect
          .poll(() => s.downloads.length, { timeout: 30_000 })
          .toBeGreaterThan(0)
          .catch(() => {}),
      ])
    }
    if (file.slow) await slowly(s, start, file, slowTimeout)
    else {
      await start()
      await expectFile(s, file, 60_000)
    }
  } else if ('exportFormats' in outcome) {
    const dialog = await dialogMatching(page, /^Export/)
    await dialog.locator(`button[title="Export as ${choice}"]`).click()
    const exportButton = dialog.getByRole('button', { name: 'Export', exact: true })
    const file = outcome.exportFormats[choice!]!
    if (file.slow) await slowly(s, () => exportButton.click(), file, slowTimeout)
    else {
      await exportButton.click()
      await expectFile(s, file, 60_000)
    }
  } else if ('chooser' in outcome) await expect.poll(() => s.choosers).toBe(1)
  else if ('newTab' in outcome) {
    await expect(page.locator('.tab')).toHaveCount(tabs + 1)
    await expect.poll(() => activeTitle(page), { timeout: 60_000 }).toMatch(outcome.newTab)
    if (s.kind === 'docs' || s.kind === 'code') {
      await editor(page, s.kind)
      if (s.kind === 'code')
        await expect(page.locator('.editor-page[data-editor-kind="code"]')).toHaveCount(2)
      else await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Untitled')
    }
  } else if ('reopen' in outcome)
    await expect.poll(() => activeTitle(page), { timeout: 60_000 }).toMatch(outcome.reopen)
  else if ('stays' in outcome) {
    await page.waitForTimeout(1000)
    expect(s.downloads).toHaveLength(0)
    expect(await page.locator('.tab').count()).toBe(tabs)
  } else if ('rename' in outcome) {
    await expect(page.locator('.tab-rename')).toBeFocused()
    await page.keyboard.press('Escape')
  } else if ('address' in outcome) await expect(page).toHaveURL(outcome.address)
  else if ('dialog' in outcome) {
    const dialog = await dialogMatching(page, outcome.dialog)
    if (outcome.confirm) {
      const confirm = () => dialog.getByRole('button', { name: outcome.confirm }).click()
      const printed = async () => {
        await expect
          .poll(
            () => page.evaluate(() => (window as unknown as { __prints?: number }).__prints ?? 0),
            {
              timeout: 120_000,
            },
          )
          .toBe(1)
        return page.evaluate(() => (window as unknown as { __printAt: number }).__printAt)
      }
      if (outcome.file) await slowly(s, confirm, outcome.file, slowTimeout)
      else if (outcome.then === 'print' && outcome.slow)
        await slowlyUntil(s, confirm, printed, 'Print')
      else {
        await confirm()
        if (outcome.then === 'print') await printed()
      }
    }
  } else if ('panel' in outcome) await expect(s.frame.locator(outcome.panel)).toBeVisible()
  else if ('print' in outcome)
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __prints?: number }).__prints ?? 0), {
        timeout: 120_000,
      })
      .toBe(1)
  else if ('status' in outcome)
    await expect
      .poll(async () => {
        for (const frame of page.frames())
          if (await frame.getByRole('status').filter({ hasText: outcome.status }).count())
            return true
        return false
      })
      .toBe(true)
  else if ('toggle' in outcome) {
    // choose() clicked it: the menu shows it the other way round now
    // a toggle in a submenu (Music's File › Export ▸) is read inside it
    const [parent, child] = path.split('/') as [string, string | undefined]
    const state = async () => {
      await trigger(s.frame).click()
      if (child)
        await openSubmenu(
          s.frame,
          s.frame
            .locator('.gladoffice-file-menu-panel[role=menu]')
            .first()
            .locator('[role=menuitem][aria-haspopup=menu]')
            .filter({ hasText: parent }),
        )
      const item = s.frame
        .locator('[role=menuitemcheckbox]')
        .filter({ hasText: child ?? parent })
        .first()
      const checked = await item.getAttribute('aria-checked')
      await page.keyboard.press('Escape')
      // the first Escape leaves a submenu for its parent, the second closes the menu
      if (child) await page.keyboard.press('Escape')
      return checked
    }
    const after = await state()
    await choose(s, path)
    expect(await state()).not.toBe(after)
  }
  expect(s.errors.slice(errors), 'page errors').toEqual([])
}

test.describe.configure({ mode: 'parallel' })

for (const [id, target] of Object.entries(targets))
  test(`every File entry of ${id} does what its spec says`, async ({ browser }) => {
    test.setTimeout(45 * 60_000)
    const newSession = async () =>
      openSession(await (await browser.newContext({ acceptDownloads: true })).newPage(), target)
    let s = await newSession()
    const failures: string[] = []
    if (id === 'docs' || id === 'code') {
      await editor(s.page, id)
      await expect(s.page.locator('.tab')).toHaveCount(1)
    }
    const shown = await menuEntries(s)
    if (id === 'slides' || id === 'design' || id === 'website') {
      expect(shown.has('Commands'), `${id} uses the top bar's command search`).toBe(false)
    }
    // every entry the menu shows has a case, and every case that is not optional is shown
    const unknown = [...shown.keys()].filter((label) => !target.entries[label])
    expect(unknown, `${id}: entries without a case here`).toEqual([])
    const missing = Object.keys(target.entries).filter(
      (label) => !target.entries[label]!.optional && !shown.has(label),
    )
    expect(missing, `${id}: cases the menu does not show`).toEqual([])
    for (const [path, enabled] of shown) {
      const outcome = target.entries[path]!
      if ('disabled' in outcome) {
        expect(enabled, `${id} › ${path} is disabled: ${outcome.disabled}`).toBe(false)
        continue
      }
      expect(enabled, `${id} › ${path} is enabled`).toBe(true)
      let choices: (string | undefined)[] = [undefined]
      if ('types' in outcome || 'exportFormats' in outcome) {
        if (!(await usable(s).catch(() => false))) {
          await s.page.context().close()
          s = await newSession()
        }
        choices = await offered(s, path, 'types' in outcome)
        const known = Object.keys('types' in outcome ? outcome.types : outcome.exportFormats)
        expect(
          choices.filter((choice) => !known.includes(choice!)),
          `${id} › ${path}: types without a case here`,
        ).toEqual([])
      }
      for (const choice of choices)
        await test.step(`${path}${choice ? ` › ${choice}` : ''}`, async () => {
          // WebKit in Playwright cannot export video (no encoder it reports; video-export.spec.ts)
          if (choice === 'Video' && browser.browserType().name() === 'webkit') return
          if (!(await usable(s).catch(() => false))) {
            await s.page.context().close()
            s = await newSession()
          }
          // one failing entry does not hide the others: all are reported at the end
          try {
            await run(s, path, outcome, choice)
          } catch (error) {
            failures.push(`${path}${choice ? ` › ${choice}` : ''}: ${String(error).split('\n')[0]}`)
            await s.page.context().close()
            s = await newSession()
          }
        })
    }
    await s.page.context().close()
    expect(failures, `${id}: entries that did not do what their spec says`).toEqual([])
  })

/** the types Save As offers, or the formats Export design offers, as they are shown */
async function offered(s: Session, path: string, types: boolean): Promise<string[]> {
  await choose(s, path)
  let choices: string[]
  if (types) {
    const chooser = s.page.locator('#save-format-dialog')
    await expect(chooser).toBeVisible()
    choices = (await typeEntries(chooser)).map((entry) => entry.value)
  } else {
    const dialog = await dialogMatching(s.page, /^Export/)
    const buttons = dialog.locator('button[title^="Export as "]')
    await expect(buttons.first()).toBeVisible()
    choices = (await buttons.evaluateAll((b) => b.map((x) => x.getAttribute('title')!))).map((t) =>
      t.replace(/^Export as /, ''),
    )
  }
  await s.page.keyboard.press('Escape')
  await expect.poll(async () => (await dialogs(s.page)).length).toBe(0)
  return choices
}
