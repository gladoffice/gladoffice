// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { IMAGE_SAVE_OPTIONS } from '../exports/image-routes'
import { AUDIO_OPTIONS } from '../exports/audio-routes'
import { MUSIC_OPTIONS } from '../exports/music-routes'
import { EXPORT_AREAS } from '../exports/routes'
import type { CommandDef } from '../registry'
import { FEATURE_BETA_FORMATS } from '@gladoffice/platform/features'
import { formatShown } from '../beta-formats'
import { EMBED_FONTS_OPTION } from '../embed-fonts'

/** OCR's languages for `convert` of a scanned PDF and `image read --ocr` (formats/ocr-node.ts) */
export const OCR_LANG_OPTION = {
  name: 'ocr-lang',
  value: 'codes|none',
  description:
    'scanned PDF→docx/pptx/txt, image read --ocr: OCR languages, up to three codes joined by + (eng+deu; default eng; chi_sim, jpn, …: `guide pdf ocr`); none: no OCR. Language data downloads once from gladoffice.com, or set GLADOFFICE_TESSDATA_DIR',
} as const

/** the font files the Font viewer opens, and what its Save As writes (viewers.md, Font) */
export const FONT_FILES = ['ttf', 'otf', 'woff', 'woff2', 'ttc', 'otc']
/** `SUBTITLE_FORMATS` of the subtitle package, which is not loaded at startup */
export const SUBTITLES = ['srt', 'vtt', 'ass', 'ssa', 'sbv', 'ttml', 'lrc']
const FONT_TARGETS = ['ttf', 'otf', 'woff2']

/**
 * Conversions that run in this process. The app's own exports (PDF, pictures, video
 * and more of designs, decks, Word, Excel and SVG files) are the headless export areas
 * (exports/routes.ts); what neither makes (HTML to Word, other sources to PDF) answers
 * `unsupported`. Diagrams in Markdown are drawn in a local browser when there is one
 * (formats/diagrams.ts).
 */
export const ROUTES: Record<string, readonly string[]> = {
  // `svg`: the vector art as the SVG Vector editor imports it (svg-editor.md, Import of .ai
  // and PDF); `.ai` is Illustrator's, saved with its PDF part
  pdf: ['docx', 'pptx', 'xlsx', 'svg'],
  ai: ['svg'],
  // glad: its columns of numbers as chart slides (conversions.md, 13)
  csv: ['xlsx', 'glad'],
  xls: ['xlsx'],
  xlsb: ['xlsx'],
  ods: ['xlsx'],
  // glad: headings and lists as a presentation (conversions.md, 12)
  // site, video: that presentation as a website or a video (14)
  md: ['docx', 'html', 'epub', 'glad', 'site', 'video'],
  markdown: ['docx', 'html', 'epub', 'glad', 'site', 'video'],
  docx: ['md', 'html', 'txt', 'epub', 'gladdoc', 'dotx', 'glad', 'site', 'video'],
  docm: ['dotm'],
  potm: ['pptm'],
  ppsm: ['pptm'],
  xlsx: ['csv', 'tsv', 'json', 'html', 'gladsheet', 'glad'],
  xlsm: ['csv', 'gladsheet', 'glad'],
  // music (docs/spec/music.md, Command line and MCP)
  gladmusic: ['musicxml', 'mid', 'midi', 'abc'],
  abc: ['gladmusic'],
  musicxml: ['gladmusic'],
  mxl: ['gladmusic'],
  mscz: ['gladmusic'],
  mscx: ['gladmusic'],
  xml: ['gladmusic'],
  mid: ['gladmusic'],
  midi: ['gladmusic'],
  // the viewers' Save As (docs/spec/viewers.md, AI › CLI and MCP; formats/viewer-convert.ts)
  epub: ['azw3'],
  eml: ['pdf'],
  msg: ['eml', 'pdf'],
  ics: ['csv', 'xlsx'],
  vcf: ['csv', 'xlsx'],
  ipynb: ['py', 'html', 'pdf'],
  ...Object.fromEntries(FONT_FILES.map((from) => [from, FONT_TARGETS.filter((to) => to !== from)])),
  '7z': ['zip'],
  tar: ['zip'],
  tgz: ['zip'],
  gz: ['zip'],
  dxf: ['svg'],
  // subtitles (docs/spec/subtitles.md, 3)
  ...Object.fromEntries(
    [...SUBTITLES, 'dfxp'].map((from) => [from, SUBTITLES.filter((to) => to !== from)]),
  ),
}

/** every route: the in-process conversions plus the headless exports (exports/routes.ts) */
export function allRoutes(withBeta = FEATURE_BETA_FORMATS): Record<string, readonly string[]> {
  const all: Record<string, string[]> = {}
  for (const table of [ROUTES, ...EXPORT_AREAS.map((a) => a.routes)])
    for (const [from, tos] of Object.entries(table))
      if (formatShown(from, withBeta)) all[from] = [...new Set([...(all[from] ?? []), ...tos])]
  // a .gladdoc is decoded to its docx first: the docx targets, and the docx itself (a .docm
  // when it holds macros); a .gladsheet to its xlsx (an .xlsm when it holds macros:
  // docs/spec/conversions.md, 11)
  all.gladdoc = ['docx', 'docm', ...all.docx!.filter((to) => to !== 'gladdoc')]
  all.gladsheet = ['xlsx', 'xlsm', ...all.xlsx!.filter((to) => to !== 'gladsheet')]
  // a macro-enabled file or a template converts as its family's file: to that file and to its
  // targets
  for (const [form, plain] of Object.entries(OFFICE_FAMILY))
    all[form] = [...new Set([plain, ...(all[form] ?? []), ...all[plain]!])].filter(
      (to) => to !== form,
    )
  return all
}

/**
 * The macro-enabled files and templates `convert` reads, and their family's document
 * (docs/spec/conversions.md, 11): the macros are dropped first, except into .gladdoc and
 * .gladsheet, which keep them, and a template becomes the new document Office makes from it.
 */
export const OFFICE_FAMILY: Readonly<Record<string, 'docx' | 'xlsx' | 'pptx'>> = {
  docm: 'docx',
  dotm: 'docx',
  dotx: 'docx',
  xlsm: 'xlsx',
  xltm: 'xlsx',
  xltx: 'xlsx',
  pptm: 'pptx',
  potx: 'pptx',
  potm: 'pptx',
  ppsm: 'pptx',
}

/** every route, the sources with the same targets together: `csv/xls/xlsb/ods→xlsx, …` */
function describeRoutes(): string {
  // an area with a brief is named by it, not route by route
  const briefed = EXPORT_AREAS.filter((a) => a.brief)
  // sources with the same targets share one entry: `csv/xls/xlsb/ods→xlsx`
  const byTargets = new Map<string, string[]>()
  for (const [from, tos] of Object.entries(allRoutes())) {
    const rest = tos.filter((to) => !briefed.some((a) => a.routes[from]?.includes(to)))
    if (rest.length) byTargets.set(rest.join('/'), [...(byTargets.get(rest.join('/')) ?? []), from])
  }
  return [
    ...[...byTargets].map(([tos, froms]) => `${froms.join('/')}→${tos}`),
    ...briefed.map((a) => a.brief!),
  ].join(', ')
}

export const convertCommand: CommandDef = {
  name: 'convert',
  summary:
    "Convert a document to another format using the GladOffice engines; a .glad's or .pptx's PDF, pictures, SVG, Word, video, animated pictures, PowerPoint and website (--to html), a .docx's or .xlsx's PDF and an .svg's PDF, frames and video are the app's own exports, most in a local Chrome (--to hyperframes, for a .glad alias zip, is a HyperFrames video composition, not a website; --to zip is a .pptx's slide pictures, a .pdf's page pictures, an .svg's frames, an archive's files). Every route, with the command for formats convert does not make: `gladoffice guide export`; one file's: `gladoffice export <file>`.",
  usage:
    'convert <file|glob>... --to <format>|<category>=<format> [--out <path|folder>] [--recipe <file>] [--force] [--embed-fonts all|<family>,…] [--password <pw>] [--ocr-lang <codes>|none] [--sheet <name>] [--markup all|none] [--template <id>] [--notes] [--scale 1|2|3] [--dpi <n>] [--page-size fit|a4|letter] [--html-format folder|single] [--exact] [--pages <range>] [--transparent] [--seconds-per-page <s>] [--text embed|outline|names] [--ids a,b | --artboards] [--time <ms>] [--width <px>] [--height <px>] [--background #rrggbb|none] [--max-bytes <n>] [--fps <n>] [--resolution <px|page>] [--quality <q>] [--no-sound] [--no-captions] [--recording] [--srt] [--run-code] [--lossless] [--colors <n>] [--dither] [--bits 16|24] [--bitrate kbps] [--start s] [--end s] [--no-accompaniment]',
  options: [
    {
      name: 'to',
      value: 'format',
      description: 'format, or <category>=<format> (docs=pdf): ' + describeRoutes(),
    },
    {
      name: 'out',
      value: 'path',
      description:
        'output file or folder (default: beside it); `convert <file> <output>` without --to takes the format from the output',
    },
    // docs/spec/conversions.md, 10.9
    {
      name: 'recipe',
      value: 'file',
      description:
        'run a recipe saved in Batch convert (its steps and format) on every file, into the --out folder; without files: check it and print its steps',
    },
    { name: 'force', description: 'overwrite the output file' },
    // docs/spec/font-embedding.md, 6
    EMBED_FONTS_OPTION,
    {
      name: 'folder',
      description:
        'gladdoc, gladsheet, gladimage: write the folder form (also when the output ends in / or is a folder)',
    },
    {
      name: 'password',
      value: 'pw',
      description: 'password for an encrypted PDF, .docx, .xlsx or .pptx',
    },
    OCR_LANG_OPTION,
    {
      name: 'sheet',
      value: 'name',
      description:
        'xlsx→csv/tsv/json/glad: the sheet (default: active); xlsx→pdf: that sheet alone (default: every visible sheet)',
    },
    {
      name: 'formatted',
      description: 'xlsx→csv/tsv/json: cells as the grid shows them, not their values',
    },
    {
      name: 'region',
      value: 'XX',
      description:
        "xlsx→csv/html, csv→xlsx: dates and numbers as region XX writes them, a CSV split by ; where its decimal is a comma, e.g. DE (default: shown as in the US; a CSV's 12/31/2026 stays text unless US is given)",
    },
    {
      name: 'delimiter',
      value: 'auto|comma|semicolon|tab',
      description: 'csv→xlsx: where the fields split (default: auto, found as Sheets finds it)',
    },
    {
      name: 'decimal',
      value: 'auto|point|comma',
      description: "csv→xlsx: the numbers' decimal separator (default: auto, the region's)",
    },
    // docs/spec/docs-pdf-export.md, Markup
    {
      name: 'markup',
      value: 'all|none',
      description:
        'docx→pdf: comments in the margin and revisions marked (all, the default) or the final text without comments (none)',
    },
    // docs/spec/conversions.md, 12
    {
      name: 'template',
      value: 'id|file.json',
      description:
        'docx, md→glad, site, video: the presentation template its slides take (`design search` finds one; default: plain slides)',
    },
    // docs/spec/conversions.md, 14
    { name: 'notes', description: "a deck→site, video: with the slides' speaker notes" },
    // a design's or deck's exports (docs/spec/conversions.md, Headless exports)
    {
      name: 'scale',
      value: '1|2|3',
      description:
        'pdf, png, jpg of a .glad or .pptx (and a .pptx zip): picture density, the Export dialog Quality (default 2); png, jpg of a .pdf: × 72 dpi',
    },
    // pictures → pdf: Batch convert's Page size (docs/spec/conversions.md, 10.2)
    {
      name: 'dpi',
      value: 'n',
      description:
        "picture→pdf: the picture's pixels an inch, which set the page size (default: the picture's own, else 96)",
    },
    {
      name: 'page-size',
      value: 'fit|a4|letter',
      description:
        'picture or svg→pdf: a page the size of the picture (fit, the default), or the picture fitted on A4 or Letter',
    },
    {
      name: 'html-format',
      value: 'folder|single',
      description:
        '.glad→html: the website folder as a zip (default for a site or app) or one file (the rest)',
    },
    {
      name: 'exact',
      description:
        '.glad→html: pages with auto layout export fixed; .glad→pptx: slides whose timeline clicks cannot carry become video clips',
    },
    {
      name: 'pages',
      value: 'range',
      description:
        '.glad, .pptx (not html, zip): only these pages, such as 1-3,5; a hidden slide goes out only by its own number; .ai, .pdf→svg: the one page (default 1)',
    },
    { name: 'transparent', description: '.glad, .pptx→png: no page background' },
    {
      name: 'marks',
      description: '.glad→pdf: 3 mm bleed, crop marks and fold marks around each page',
    },
    {
      name: 'seconds-per-page',
      value: 's',
      description: '.glad, .pptx→mp4, webm, gif, apng, webp: 1-60 (default 5)',
    },
    // glad→mp4 (docs/spec/video.md, 6, MP4 from the CLI and MCP)
    {
      name: 'fps',
      value: 'n',
      description:
        "mp4, webm: frames a second, 1-60 (default 30; gif, apng, webp 15; svg: 1-120, the drawing's; video→gif: 1-24, default 15)",
    },
    {
      name: 'resolution',
      value: 'px|page',
      description:
        "mp4, webm, gif, apng, webp: the frame's short side in px (default 1080; animated pictures 720 wide), or page (svg: the height, default page)",
    },
    // svg: `svg export`'s options (docs/spec/svg-editor.md, Samples, (f))
    {
      name: 'ids',
      value: 'a,b',
      description: 'svg→png/webp/pdf/svg: only these layers, cropped, or what one artboard shows',
    },
    {
      name: 'artboards',
      description: 'svg→png/webp/pdf/svg: every artboard as a file named after it, in a .zip',
    },
    {
      name: 'time',
      value: 'ms',
      description: 'svg→pdf or a picture: the moment drawn (default 0)',
    },
    {
      name: 'width',
      value: 'px',
      description:
        'svg: output width (or --height, or --scale); video→gif: 16-720, default 480, never scaled up; docx, md→glad, video: 1080 with --height 1920, slides for a phone (default 1920 × 1080)',
    },
    { name: 'height', value: 'px', description: 'svg: output height; docx, md→glad, video: width' },
    { name: 'background', value: '#rrggbb|none', description: 'svg: the background' },
    { name: 'max-bytes', value: 'n', description: 'svg→png/webp: at most n bytes' },
    { name: 'animated', description: 'svg→webp: the animation as an animated WebP, not one frame' },
    // svg → svg (docs/spec/svg-editor.md, Optimized SVG)
    {
      name: 'svgo',
      value: 'json|file',
      description: "svg→svg: the Optimized SVG's options (the Export dialog's names) as JSON",
    },
    {
      name: 'text',
      value: 'embed|outline|names',
      description: 'svg→svg: text with its fonts embedded, as outlines, or font names (default)',
    },
    {
      name: 'quality',
      value: 'n|medium|high|very-high',
      description:
        'JPEG and lossy WebP 1-100: pictures default 90, .glad/.pptx pages as jpg default 92; mp4, webm: medium, high or very-high (default high)',
    },
    { name: 'no-sound', description: 'mp4, webm: leave the sound out' },
    { name: 'recording', description: "mp4, webm: a presentation's recorded talk, not its slides" },
    { name: 'no-captions', description: 'video, gif: do not burn the captions in' },
    {
      name: 'srt',
      description:
        'video: also write the captions beside it (subtitles-<name>.srt; <name>.srt with --no-captions)',
    },
    {
      name: 'run-code',
      description:
        'video, gif: run the code elements of a .glad you trust (sandboxed, offline) and export their frames; else their posters',
    },
    // the picture routes' other save options (exports/image-routes.ts)
    ...IMAGE_SAVE_OPTIONS.filter((o) => o.name !== 'quality'),
    ...AUDIO_OPTIONS,
    ...MUSIC_OPTIONS,
  ],
  run: (args, ctx) => import('./convert-run').then((m) => m.run(args, ctx)),
}
