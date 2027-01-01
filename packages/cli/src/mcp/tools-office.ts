// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { READ_UNITS } from '../length-units'
import { OPS_JSON, READ_THEN_APPLY, type ToolSpec } from './tool-spec'

const DOCS_INLINE =
  ' Before replaceBlocks, docs_read the range with html and copy each <img data-keep="…"> of the replaced blocks where its picture, note mark or other object belongs, unchanged, including in cells, or omit it to delete it.'

/** The table's office tools: info, convert, create, docs, merge, pdf, sheets, slides and render (in table order). */
export const OFFICE_TOOLS: ToolSpec[] = [
  {
    name: 'info',
    command: 'info',
    readOnly: true,
    description:
      "Metadata and a structure summary of a document (docx, xlsx, pptx, pdf, md, html, csv, .glad, .gladdoc file or folder, .gladmusic, .svg): page or slide count, sheets, block count, size; a .gladdoc's ids, media and whether it verifies; a song's tempo, key, bars and tracks; a drawing's size, layers, bones and tracks. Runs locally.",
    positionals: [{ key: 'file', description: 'path of the document' }],
    options: ['password'],
  },
  {
    name: 'convert',
    command: 'convert',
    description:
      'Convert files (app exports run in local Chrome; hyperframes, glad→zip: a video composition). Several: `files` + an `out` folder.',
    positionals: [
      { key: 'file', description: 'source path', optional: true },
      { key: 'files', description: 'paths or globs (*, **, ?)', optional: true, list: true },
    ],
    options: [
      {
        key: 'to',
        // every route is in export and guide("export"), not here (the MCP size budget)
        description:
          'target format, or <category>=<format> (docs=pdf); a file\'s formats: export; all: guide("export")',
      },
      'out',
      { key: 'recipe', description: 'recipe file, not to; alone: its steps' },
      'force',
      { key: 'embed_fonts', option: 'embed-fonts', description: 'all, or families a,b' },
      {
        key: 'folder',
        kind: 'boolean',
        description: 'gladdoc, gladsheet, gladimage: the folder form',
      },
      'password',
      {
        key: 'ocr_lang',
        option: 'ocr-lang',
        description: 'scanned pdf: eng+deu (eng), none',
      },
      'sheet',
      { key: 'formatted', kind: 'boolean', description: 'xlsx→csv/tsv: shown text' },
      { key: 'region', description: 'xlsx→csv, csv→xlsx: e.g. DE' },
      {
        key: 'delimiter',
        choices: ['auto', 'comma', 'semicolon', 'tab'],
        description: 'csv→xlsx',
      },
      { key: 'decimal', choices: ['auto', 'point', 'comma'], description: 'csv→xlsx' },
      {
        key: 'markup',
        choices: ['all', 'none'],
        description: 'docx→pdf: all: comments and changes (default)',
      },
      { key: 'template', description: 'docx/md→glad: its look' },
      { key: 'notes', kind: 'boolean', description: '→site/video: speaker notes' },
      // a design's or deck's exports (docs/spec/conversions.md, Headless exports)
      { key: 'scale', description: '1-3 (2)' },
      {
        key: 'html_format',
        option: 'html-format',
        choices: ['folder', 'single'],
        description: 'html',
      },
      {
        key: 'exact',
        kind: 'boolean',
        description: '→html: fixed layout; →pptx: clips',
      },
      { key: 'pages', description: '.glad/.pptx: range 1-3,5; .ai/.pdf→svg: one page' },
      { key: 'transparent', kind: 'boolean', description: '.glad/.pptx→png' },
      { key: 'marks', kind: 'boolean', description: '.glad→pdf: bleed, crop, fold marks' },
      {
        key: 'seconds_per_page',
        option: 'seconds-per-page',
        kind: 'number',
        description: '.glad/.pptx video, gif: 1-60 (5)',
      },
      // an svg's export options (`svg export`; docs/spec/svg-editor.md, Samples, (f))
      { key: 'svgo', description: 'svg→svg: options JSON' },
      { key: 'text', choices: ['embed', 'outline', 'names'], description: 'svg→svg (names)' },
      { key: 'ids', description: 'svg: layers a,b' },
      { key: 'artboards', kind: 'boolean', description: 'svg: all, zipped' },
      { key: 'time', kind: 'number', description: 'svg: ms drawn' },
      {
        key: 'width',
        kind: 'number',
        description: 'svg: px; video→gif: 16-720 (480); docx/md→glad: 1080',
      },
      { key: 'height', kind: 'number', description: 'svg: px; docx/md→glad: 1920' },
      { key: 'background', description: 'svg: #rrggbb|none' },
      { key: 'max_bytes', option: 'max-bytes', kind: 'number', description: 'svg png/webp' },
      { key: 'animated', kind: 'boolean', description: 'svg→webp' },
      // glad→mp4 (docs/spec/video.md, 6)
      { key: 'fps', kind: 'number', description: 'video 30, gif/apng/webp 15; video→gif 1-24' },
      { key: 'start', kind: 'number', description: 'video→gif: s' },
      { key: 'end', kind: 'number', description: 'video→gif: s' },
      { key: 'resolution', description: 'video, gif: short side or page' },
      {
        key: 'quality',
        kind: 'integer',
        min: 1,
        max: 100,
        description: 'jpg/webp (90; .glad/.pptx jpg 92)',
      },
      {
        key: 'video_quality',
        option: 'quality',
        choices: ['medium', 'high', 'very-high'],
        description: 'mp4/webm',
      },
      { key: 'no_sound', option: 'no-sound', kind: 'boolean', description: 'mp4/webm' },
      { key: 'recording', kind: 'boolean', description: 'mp4/webm: the talk' },
      { key: 'no_captions', option: 'no-captions', kind: 'boolean', description: 'video' },
      { key: 'srt', kind: 'boolean', description: 'mp4: also an .srt' },
      {
        key: 'run_code',
        option: 'run-code',
        kind: 'boolean',
        description: 'video/gif: run trusted .glad code (sandboxed); else posters',
      },
    ],
  },
  {
    name: 'export',
    command: 'export',
    description:
      'Lists what a file can become and the tool that makes each format; with to, makes it.',
    positionals: [{ key: 'file', description: 'path of the file' }],
    options: [
      { key: 'to', description: 'format to make; omit to list' },
      'out',
      'force',
      'password',
    ],
  },
  {
    name: 'create_docx',
    command: 'create',
    description:
      'Create a Word document from Markdown (GFM; headings, lists, tables, images by relative path, $formulas$, footnotes [^1]) or from a restricted-HTML fragment (tags per guide docs). Give exactly one of markdown, html or from. An existing .docx: docs_apply.',
    fixed: ['--type', 'docx'],
    options: [
      {
        key: 'markdown',
        option: 'from',
        kind: 'inline-md',
        description: 'the document as Markdown text',
      },
      {
        key: 'html',
        option: 'from',
        kind: 'inline-html',
        description: 'the document as a restricted-HTML fragment',
      },
      { key: 'from', description: 'path of an existing .md or .html file to build from' },
      {
        key: 'design_md',
        option: 'design-md',
        kind: 'inline-md',
        stem: 'DESIGN',
        description:
          "a project's DESIGN.md text: its tokens (colours, fonts, corners, heading sizes) become the theme",
      },
      { key: 'embed_fonts', option: 'embed-fonts', description: 'all, or families a,b' },
      { key: 'out', description: 'output .docx path', required: true },
      'force',
    ],
  },
  {
    name: 'create_xlsx',
    command: 'create',
    description:
      'Create a workbook from data: a 2-D array of cell values, { "sheets": [{ "name", "rows" }] } for several sheets, or a .csv/.json file. Strings starting with "=" are formulas; a date is the cell { "date": "2026-01-15" }. Give exactly one of data or from. Formatting, charts, more sheets: sheet_apply.',
    fixed: ['--type', 'xlsx'],
    options: [
      {
        key: 'data',
        option: 'from',
        kind: OPS_JSON,
        typed: 'xlsx-data',
        stem: 'Sheet1',
        description:
          'rows as a 2-D array (one sheet, Sheet1), or { "sheets": [{ "name", "rows" }] }',
      },
      { key: 'from', description: 'path of a .csv or .json file to build from' },
      'header',
      'decimal',
      { key: 'out', description: 'output .xlsx path', required: true },
      'force',
    ],
  },
  {
    name: 'create_pptx',
    command: 'create',
    images: true,
    description:
      'Create a .pptx from ops on a blank one-slide deck, or from a deck spec (pages of px-positioned text, shapes, images, charts, tables on a 1280x720 canvas; guide slides spec). For a short deck (up to about 5 slides) or concrete content without a design brief; then slides_audit (or audit=true here). Longer or design-sensitive decks: deck_start. Give exactly one of ops or spec.',
    fixed: ['--type', 'pptx'],
    options: [
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'slides-ops',
        description: 'JSON array of slides ops, the same objects slides_apply takes (guide slides)',
      },
      {
        key: 'spec',
        kind: OPS_JSON,
        typed: 'object',
        description: 'a deck spec object { "pages": [...] } (guide slides spec)',
      },
      {
        key: 'spec_dir',
        option: 'spec',
        description:
          'path of a directory of one-page spec files taken in name order (the deck_* tools write one)',
      },
      {
        key: 'design_md',
        option: 'design-md',
        kind: 'inline-md',
        stem: 'DESIGN',
        description:
          "a project's DESIGN.md text: its tokens (colours, fonts, corners) become the theme",
      },
      { key: 'outline_file', option: 'outline' },
      { key: 'embed_fonts', option: 'embed-fonts', description: 'all, or families a,b' },
      { key: 'out', description: 'output .pptx path', required: true },
      'force',
      {
        key: 'audit',
        kind: 'boolean',
        description: 'include the geometry audit of the built deck under detail.audit',
      },
    ],
  },
  {
    name: 'docs_read',
    command: 'docs',
    verb: 'read',
    readOnly: true,
    description:
      'Structure and text of a .docx (or .gladdoc) as 0-based blocks (paragraphs, headings, tables, images, charts), each with a 200-character preview; docs_apply ops target these indexes. full gives whole block text, range narrows; html, for replaceBlocks, marks pictures and notes as <img data-keep="…">.',
    positionals: [{ key: 'file', description: 'path of the .docx' }],
    options: [
      'password',
      'range',
      'html',
      'full',
      'max-chars',
      'comments',
      'revisions',
      'styles',
      'header-footer',
      'sections',
      'fields',
      'notes',
      'texts',
    ],
  },
  {
    name: 'docs_apply',
    command: 'docs',
    verb: 'apply',
    description:
      'Edit a .docx (or .gladdoc, written back in its form) with a batch of ops, listed in guide("docs"): read guide("docs", <group>) for their fields first. ' +
      READ_THEN_APPLY +
      'Block indexes inside one batch are live: after an insert adds two blocks, later indexes shift by two.' +
      DOCS_INLINE,
    positionals: [{ key: 'file', description: 'path of the .docx' }],
    options: [
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'docs-ops',
        description:
          'JSON array of ops, every entry with "op"; target is { "id": "<block id from docs_read>" } (stable across edits), { "blockIndexes": [n] } or { "nodeType": "heading"|"paragraph"|"listItem"|"image"|"table", "headingLevel"? }',
        required: true,
      },
      'fingerprint',
      'track',
      'author',
      'password',
      'dry-run',
      'out',
      'force',
      { key: 'embed_fonts', option: 'embed-fonts', description: 'all, or families a,b' },
    ],
  },
  {
    name: 'docs_check',
    command: 'docs',
    verb: 'check',
    readOnly: true,
    description:
      'Checks a .docx: fields not evaluated, broken references, stale TOC, missing images, empty charts, and accessibility (alternative text, headings, table headers, contrast, link texts, language, title), with the op that settles a finding in suggest; on a .gladdoc first its files (merge conflict markers).',
    positionals: [{ key: 'file', description: 'path of the .docx' }],
    options: ['password'],
  },
  {
    name: 'merge',
    command: 'merge',
    description:
      'Fill {{key}} placeholders in a .docx, .pptx or .xlsx template from a JSON object, or mail-merge an array of records (one docx, a section each, or split). Nested objects flatten to dotted keys; a docx table row naming an array field ({{items.name}}) repeats per entry; a whole xlsx cell keeps the value type. The result lists used_keys, unused_keys and unresolved_placeholders with place and cause; on_missing "error" makes one an error.',
    positionals: [{ key: 'file', description: 'path of the template (.docx, .pptx or .xlsx)' }],
    options: [
      {
        key: 'data',
        kind: OPS_JSON,
        typed: 'records',
        description: 'the values: an object, or an array of records',
        required: true,
      },
      {
        key: 'out',
        description: 'output path (required); with split, {n} or {{key}} names each',
        required: true,
      },
      { key: 'split', description: 'one file per record' },
      { key: 'labels', description: 'docx: a record per cell of the first table' },
      'force',
      { key: 'on_missing', option: 'on-missing', choices: ['keep', 'error'] },
      'password',
    ],
  },
  {
    name: 'inspect',
    command: 'inspect',
    readOnly: true,
    description:
      'Hidden data and personal information in a .docx, .xlsx or .pptx (also macro and template variants), by category with count and items: properties, personal-info, comments, revisions, hidden-text, hidden-sheets, hidden-rows-columns, hidden-slides, notes, custom-xml, picture-metadata, external-links, macros. Run before sharing; clean removes what the user picks. A PDF: all that clean would drop.',
    positionals: [{ key: 'file', description: 'path of the document' }],
    options: ['password'],
  },
  {
    name: 'clean',
    command: 'clean',
    description:
      'Remove categories of hidden data (ids from inspect, "defaults" or "all") from a .docx, .xlsx or .pptx; tracked changes are accepted, hidden sheets, slides and text deleted, other parts kept. A PDF takes only "all": rebuilt from its drawing, forms flattened, invisible text kept. In place, or to out.',
    positionals: [{ key: 'file', description: 'path of the document' }],
    options: [
      {
        key: 'remove',
        description: 'comma-separated ids, defaults or all',
        required: true,
      },
      'out',
      'force',
      'password',
    ],
  },
  {
    name: 'pdf_read',
    command: 'pdf',
    verb: 'read',
    readOnly: true,
    description:
      'Text layer of a PDF page by page (1-based page, width_pt/height_pt, text cut at 4000 characters with truncated: true) plus page count, encryption and title/author/producer. Pages 1-20 by default: page or range narrows, full reads all. fields: the form fields of the pages read, for pdf_apply; empty_reason: why a page has no text (form, scan, blank).',
    positionals: [{ key: 'file', description: 'path of the .pdf' }],
    options: [
      { key: 'page', min: 1 },
      'range',
      'password',
      'full',
      'max-chars',
      {
        key: 'with',
        description:
          'also: sizes,notes,links,images,bookmarks,attachments,decorations,security (signatures),accessibility or all',
      },
      { key: 'find', description: 'text to locate on the pages read' },
      'texts',
    ],
  },
  {
    name: 'pdf_apply',
    command: 'pdf',
    verb: 'apply',
    description:
      'Edit a PDF with a batch of ops, listed in guide("pdf"): read guide("pdf", <group>) for their fields first. Groups: forms (fill, reset, flatten; pdf_read lists the fields), pages (rotate, delete, insert, duplicate, reorder, resize, N-up), page-files (merge another PDF, extract, split, crop), markup (highlights, shapes, text boxes, stamps, notes, links), signature (a picture), decoration (watermarks, headers and footers, page numbers, Bates, backgrounds), document (Info, bookmarks, compress), redaction.',
    positionals: [{ key: 'file', description: 'path of the .pdf' }],
    options: [
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'pdf-ops',
        description: 'JSON array of pdf ops, every entry with "op"',
        required: true,
      },
      'fingerprint',
      'author',
      { key: 'region', description: 'of {date}, e.g. DE' },
      'password',
      'dry-run',
      'out',
      'force',
    ],
  },
  {
    name: 'sheet_read',
    command: 'sheet',
    verb: 'read',
    readOnly: true,
    description:
      'Cells of one worksheet of an .xlsx (or .gladsheet) as raw values (0.25, date serials) with formulas by A1 address, plus sheet features (panes, filter, charts, tables). Defaults to the active sheet, up to 500x100 cells (the result says when truncated). stats: counts and the sheet list; formats: styling, column widths, row heights.',
    positionals: [{ key: 'file', description: 'path of the .xlsx' }],
    options: [
      'sheet',
      'range',
      { key: 'cols', kind: 'string', description: 'only these columns, e.g. A,C,E:G' },
      'max-rows',
      'where',
      'stats',
      'texts',
      'formats',
      'delimiter',
      'decimal',
      'password',
    ],
  },
  {
    name: 'sheet_apply',
    command: 'sheet',
    verb: 'apply',
    description:
      'Edit an .xlsx (or .gladsheet, written back in its form): cells sets values, formulas and styles by address; ops runs the workbook DSL (formatting, charts, images, tables, filters, validation, page setup, protection, names, sheets), listed in guide("sheets"): read guide("sheets", <group>) for their fields first. Give exactly one of cells or ops. ' +
      READ_THEN_APPLY +
      'Ops run in order, each seeing the previous result; structural ops (rows, columns, sheets) need their own batch.',
    positionals: [{ key: 'file', description: 'path of the .xlsx' }],
    options: [
      'sheet',
      {
        key: 'cells',
        kind: OPS_JSON,
        typed: 'cells',
        description:
          'JSON array of { "cell": "B2", "sheet"?, "value"? | "formula"?, "style"? }; style takes the format fields of the formatRange op',
      },
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'sheets-ops',
        description: 'JSON array of workbook DSL ops',
      },
      'fingerprint',
      'password',
      'dry-run',
      'out',
      'force',
    ],
  },
  {
    name: 'sheet_check',
    command: 'sheet',
    verb: 'check',
    readOnly: true,
    description:
      'Checks an .xlsx: formula errors, formulas not evaluated, missing sheet references, broken names, chart references, number overflow, mixed columns, numbers stored as text, and accessibility (alternative text, sheet names, table headers, merged cells); on a .gladsheet first its files (merge conflict markers, rows and formulas to review after a git merge).',
    positionals: [{ key: 'file', description: 'path of the .xlsx' }],
    options: ['password'],
  },
  {
    name: 'slides_read',
    command: 'slides',
    verb: 'read',
    readOnly: true,
    description:
      'Structure of a .pptx: slides s_<n> with their elements e_* (kind, text preview, EMU geometry), tables and with full the whole text and speaker notes. The ids are what slides_apply ops target and return (created). layouts lists the layouts for addSlideWithLayout and, with their paths, the layouts and masters whose elements ops edit through target.part.',
    positionals: [{ key: 'file', description: 'path of the .pptx' }],
    options: [
      'slide',
      'full',
      'layouts',
      'max-chars',
      { key: 'units', choices: READ_UNITS },
      'password',
      'texts',
    ],
  },
  {
    name: 'slides_apply',
    command: 'slides',
    verb: 'apply',
    description:
      'Edit a .pptx with a batch of ops, listed in guide("slides"): read guide("slides", <group>) for their fields first. ' +
      READ_THEN_APPLY +
      "setText runs inherit the element's first run style unless a field is set. addPicture takes a local image path in bytes. Ops run in order; a later op may target a slide an earlier op added. After the edit, slides_audit for overflow, then slides_read to confirm.",
    positionals: [{ key: 'file', description: 'path of the .pptx' }],
    options: [
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'slides-ops',
        description: 'JSON array of ops; target is { "slide": <index|"s_n">, "el"?: "e_*" }',
        required: true,
      },
      'fingerprint',
      'password',
      'dry-run',
      'out',
      'force',
      { key: 'embed_fonts', option: 'embed-fonts', description: 'all, or families a,b' },
    ],
  },
  {
    name: 'slides_audit',
    command: 'slides',
    verb: 'audit',
    readOnly: true,
    description:
      'Layout audit of a .pptx per slide: text overflow, elements off the slide, overlaps and stretched pictures (by over 5%), with element ids and a suggested setTransform op for slides_apply. Heuristic glyph widths.',
    positionals: [{ key: 'file', description: 'path of the .pptx' }],
    options: [
      'slide',
      'password',
      {
        key: 'brief',
        description:
          "the user's words (text or a text file path): adds the fact check (facts) and measures to compare rounds",
      },
    ],
  },
  {
    name: 'slides_check',
    command: 'slides',
    verb: 'check',
    readOnly: true,
    description:
      'Accessibility of a .pptx (titles, alternative text, table headers, contrast, reading order), or a deck-flow file: outline.json or one page spec, against outline.json and style.md beside it or one folder up (the deck_* tools do this for theirs).',
    positionals: [{ key: 'file', description: 'path of the .pptx, .json or their folder' }],
    options: ['password', { key: 'outline_file', option: 'outline' }, 'page'],
  },
  {
    name: 'slides_replace',
    command: 'slides',
    verb: 'replace',
    description:
      'Rebuild one slide of a .pptx the staged flow built from a one-page spec file on disk; slide ids and incoming links stay intact. deck_replace does this from an inline page.',
    positionals: [{ key: 'file', description: 'path of the .pptx' }],
    options: [
      { key: 'slide', kind: 'integer', description: '0-based slide to rebuild', required: true },
      {
        key: 'spec_file',
        option: 'spec',
        description: 'path of the one-page spec file',
        required: true,
      },
      'password',
      { key: 'outline_file', option: 'outline' },
      'dry-run',
      'out',
      'force',
    ],
  },
  {
    name: 'render',
    command: 'render',
    images: true,
    description:
      'One PNG per page, in out, returned as images (maybe smaller): a PDF via PDFium; a .pptx, .glad, .docx or .xlsx laid out by its editor in a local Chrome or Edge. page: one page; time, every, around: .glad frames; grid: a contact sheet of every page.',
    positionals: [{ key: 'file', description: 'path of the file' }],
    options: [
      { key: 'out', description: 'directory for the PNGs', required: true },
      'page',
      'password',
      { key: 'markup', choices: ['all', 'none'], description: '.docx: none, final text (all)' },
      {
        key: 'time',
        kind: 'number',
        description: ".glad frame at ms (the video's clock, or with page the page's)",
      },
      // frames over time (docs/spec/video.md, 6)
      { key: 'every', kind: 'integer', description: '.glad: a frame every ms, as a sheet' },
      { key: 'around', kind: 'integer', description: '.glad: a strip of frames around ms' },
      {
        key: 'transitions',
        kind: 'boolean',
        description:
          ".glad video frames (or a fly-through deck's, on its video clock): draw transitions and fly-through moves (default at rest)",
      },
      {
        key: 'run_code',
        option: 'run-code',
        kind: 'boolean',
        description: '.glad frames: run the code you trust (sandboxed); else posters',
      },
      { key: 'step', kind: 'integer', description: 'ms apart (100)' },
      { key: 'span', kind: 'integer', description: 'ms (600)' },
      { key: 'scale', description: 'px per PDF point or page px, up to 4 (default 1)' },
      {
        key: 'rulers',
        kind: 'boolean',
        description: 'rulers in PDF points or page px (default false)',
      },
      {
        key: 'ruler_grid',
        option: 'ruler-grid',
        kind: 'boolean',
        description: 'a faint grid on the rulers',
      },
      { key: 'grid', kind: 'boolean', description: 'also a contact sheet of every page' },
      'cols',
      'tile',
    ],
  },
]
