// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { LIBRARY_SORTS } from '../../../music-library/src/sort'
import { STYLE_PROMPT_CHOICES } from '../commands/guide'
import { VIEWER_TOOLS } from '../commands/viewers'
import { z } from 'zod'
import type { CommandRegistry, OptionDef } from '../registry'
import type { McpMode } from './run'
import { READ_UNITS } from '../length-units'
import type { JsonSchema } from '../op-catalog'
import type { TypedKey, TypedSchemas } from './op-schemas'
import { FEATURE_3D, FEATURE_SVG } from '../../../platform/src/features'
import { KINDS } from '../commands/design'

/**
 * How a tool parameter reaches the command: `inline` values are written to a
 * scratch file whose path is passed to the option, so an MCP client without a
 * filesystem can still send ops, specs and Markdown.
 */
type ParamKind =
  | 'string'
  | 'boolean'
  | 'integer'
  | 'number'
  | 'inline-json'
  | 'inline-md'
  | 'inline-html'
  | 'inline-abc'
  | 'list'

interface ParamSpec {
  /** parameter name in the tool schema */
  key: string
  /** the command option it becomes (`--<option>`); absent when key and option match */
  option?: string
  kind?: ParamKind
  /** closed set of string values; the schema becomes an enum */
  choices?: readonly string[]
  /** inline-json parameters: the typed schema advertised to clients (op-schemas.ts); runtime stays permissive */
  typed?: TypedKey
  description?: string
  required?: boolean
  /** inline parameters: the file name the command sees (a sheet is named after it) */
  stem?: string
}

interface PositionalSpec {
  key: string
  description: string
  optional?: boolean
}

interface ToolSpec {
  name: string
  command: string
  verb?: string
  description: string
  positionals?: PositionalSpec[]
  /** argv appended to every call (`--type docx`) */
  fixed?: string[]
  /** a bare name takes its description from the command's OptionDef */
  options?: (string | ParamSpec)[]
  /** attach the PNGs listed in detail.files as image content */
  images?: boolean
  /** the text content is the result's summary, not the JSON envelope (guides) */
  plainText?: boolean
  readOnly?: boolean
}

export interface ResolvedParam extends Required<Pick<ParamSpec, 'key' | 'option' | 'kind'>> {
  description: string
  required: boolean
  choices?: readonly string[]
  typed?: TypedKey
  stem?: string
}

export interface ResolvedTool extends ToolSpec {
  params: ResolvedParam[]
}

const INTEGER_OPTIONS = new Set([
  'slide',
  'page',
  'max',
  'max-chars',
  'max-rows',
  'cols',
  'pad',
  'tile',
  'block',
  'limit',
])
const NUMBER_OPTIONS = new Set(['scale', 'time'])

const OPS_JSON = 'inline-json' as const

// the guide's 3D domain, named only with the 3D switch on (resolveTools)
const GUIDE_DOMAIN_3D = ' | 3d'
const GUIDE_TOPICS_3D = ', for 3d: ops | animation | recipe | gallery'
// the guide's SVG domain, named only with the SVG switch on (resolveTools)
const GUIDE_DOMAIN_SVG = ' | svg'

const READ_THEN_APPLY = 'Ops target the ids and indexes the matching *_read tool lists. '

export const TOOLS: ToolSpec[] = [
  {
    name: 'info',
    command: 'info',
    readOnly: true,
    description:
      "Metadata and a structure summary of a document (docx, xlsx, pptx, pdf, md, html, csv, .glad, .gladmusic, .svg): page or slide count, sheets, block count, size; a song's tempo, key, bars and tracks; a drawing's size, layers, bones and tracks. Runs locally.",
    positionals: [{ key: 'file', description: 'path of the document' }],
    options: ['password'],
  },
  {
    name: 'convert',
    command: 'convert',
    description:
      'Convert a document to another format with the GladOffice engines (pdf, docx, xlsx, pptx, md, html, csv, a .glad video to a HyperFrames zip; the `to` description lists the routes). PDF output is not available outside the GladOffice app. Output defaults to the input name with the new extension.',
    positionals: [{ key: 'file', description: 'path of the source document' }],
    options: ['to', 'out', 'force', 'password', 'sheet'],
  },
  {
    name: 'create_docx',
    command: 'create',
    description:
      'Create a new Word document from Markdown (GFM; headings, lists, tables, images by relative path, $formulas$) or from a restricted-HTML fragment (tags per guide docs). Give exactly one of markdown, html or from. Edits to an existing .docx go through docs_apply instead.',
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
        key: 'designMd',
        option: 'design-md',
        kind: 'inline-md',
        stem: 'DESIGN',
        description:
          "a project's DESIGN.md text: its tokens (colours, fonts, corners, heading sizes) become the theme",
      },
      { key: 'out', description: 'output .docx path (required)', required: true },
      'force',
    ],
  },
  {
    name: 'create_xlsx',
    command: 'create',
    description:
      'Create a new workbook from data: a 2-D array of cell values, { "sheets": [{ "name", "rows" }] } for several sheets, or a .csv/.json file. Strings starting with "=" are formulas. Give exactly one of data or from. Formatting, charts and more sheets afterwards: sheet_apply.',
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
      { key: 'out', description: 'output .xlsx path (required)', required: true },
      'force',
    ],
  },
  {
    name: 'create_pptx',
    command: 'create',
    images: true,
    description:
      'Create a .pptx in one call from ops on a blank one-slide deck, or from a deck spec (pages of px-positioned text, shapes and images on a 1280x720 canvas; guide slides spec). This is the path for a short deck (up to about 5 slides) and whenever the user gives concrete content and no design brief: write the ops or the spec directly, then slides_audit for the geometry (or audit=true here). The staged deck_start / deck_page / deck_build flow is for longer or design-sensitive presentations a person will present. Give exactly one of ops or spec.',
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
        key: 'designMd',
        option: 'design-md',
        kind: 'inline-md',
        stem: 'DESIGN',
        description:
          "a project's DESIGN.md text: its tokens (colours, fonts, corners) become the theme",
      },
      'outline',
      { key: 'out', description: 'output .pptx path (required)', required: true },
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
      'Structure and text of a .docx as 0-based blocks (paragraphs, headings, tables, images, charts) with a 200-character preview each; the block indexes are what docs_apply ops target. Flags add comments, tracked changes, styles, sections, fields, notes or header/footer text. Use full for whole block text, range to narrow.',
    positionals: [{ key: 'file', description: 'path of the .docx' }],
    options: [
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
    ],
  },
  {
    name: 'docs_apply',
    command: 'docs',
    verb: 'apply',
    description:
      'Edit a .docx with a batch of ops, listed by name: read guide("docs", <group>) for their fields first. ' +
      READ_THEN_APPLY +
      'Block indexes inside one batch are live: after an insert adds two blocks, later indexes shift by two. Atomic by default: a rejected op writes nothing. dry_run validates without writing.',
    positionals: [{ key: 'file', description: 'path of the .docx' }],
    options: [
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'docs-ops',
        description:
          'JSON array of ops, every entry with "op"; target is { "blockIndexes": [n] } or { "nodeType": "docHeading"|"docParagraph"|"docListItem"|"image"|"table", "headingLevel"? }',
        required: true,
      },
      'track',
      'author',
      'dry-run',
      'best-effort',
      'stop-on-error',
      'out',
      'force',
    ],
  },
  {
    name: 'docs_check',
    command: 'docs',
    verb: 'check',
    readOnly: true,
    description:
      'Consistency checks on a .docx: fields not evaluated, broken references, stale TOC, missing images, empty charts, empty headings; one finding per issue.',
    positionals: [{ key: 'file', description: 'path of the .docx' }],
  },
  {
    name: 'merge',
    command: 'merge',
    description:
      'Fill {{key}} placeholders in a .docx, .pptx or .xlsx template with values from a JSON object and write the result to out (nested objects flatten to dotted keys; whitespace inside the braces is tolerated; a whole-cell placeholder in xlsx takes the value type). The result lists used_keys, unused_keys and unresolved_placeholders with their location (block / slide + element / sheet + cell) and reason (no_key; split_placeholder when something other than text, such as a field, sits inside the braces; unreachable_nested inside a nested pptx group); strict makes an unresolved placeholder an error.',
    positionals: [{ key: 'file', description: 'path of the template (.docx, .pptx or .xlsx)' }],
    options: [
      {
        key: 'data',
        kind: OPS_JSON,
        typed: 'object',
        description: 'the values as a JSON object, e.g. { "name": "Ada", "amount": 12 }',
        required: true,
      },
      { key: 'out', description: 'output path (required)', required: true },
      'force',
      'strict',
    ],
  },
  {
    name: 'pdf_read',
    command: 'pdf',
    verb: 'read',
    readOnly: true,
    description:
      'Text layer of a PDF page by page (1-based page, width_pt/height_pt, text clipped to 4000 characters with truncated: true) plus page count, encrypted flag and title/author/producer metadata; extracted locally with pdfium, no app process. Reads pages 1-20 by default and says how to get the rest: page or range narrows, full reads every page uncapped. Scanned pages come back with empty text (convert to docx runs OCR).',
    positionals: [{ key: 'file', description: 'path of the .pdf' }],
    options: ['page', 'range', 'password', 'full', 'max-chars'],
  },
  {
    name: 'sheet_read',
    command: 'sheet',
    verb: 'read',
    readOnly: true,
    description:
      'Cells of one worksheet as raw values (0.25, date serials) with formulas keyed by A1 address, plus sheet features (panes, filter, charts, tables). Defaults to the active sheet and up to 500x100 cells; the result says when it truncated. stats for counts and the sheet list, formats for styling, column widths and row heights, where to list only cells of one kind.',
    positionals: [{ key: 'file', description: 'path of the .xlsx' }],
    options: ['sheet', 'range', 'cols', 'max-rows', 'where', 'stats', 'formats'],
  },
  {
    name: 'sheet_apply',
    command: 'sheet',
    verb: 'apply',
    description:
      'Edit an .xlsx: cells sets values, formulas and styles by address; ops runs the workbook DSL (formatting, charts, images, tables, filters, validation, page setup, protection, names, sheets), listed by name: read guide("sheets", <group>) for their fields first. Give exactly one of cells or ops. ' +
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
          'JSON array of { "cell": "B2", "sheet"?, "value"? | "formula"?, "style"? }; style takes the format fields of the format_range op',
      },
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'sheets-ops',
        description: 'JSON array of workbook DSL ops',
      },
      'dry-run',
      'best-effort',
      'stop-on-error',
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
      'Consistency checks on an .xlsx: formula errors, formulas not evaluated, missing sheet references, broken defined names, chart references, number overflow; one finding per issue.',
    positionals: [{ key: 'file', description: 'path of the .xlsx' }],
  },
  {
    name: 'slides_read',
    command: 'slides',
    verb: 'read',
    readOnly: true,
    description:
      'Structure of a .pptx: slides s_<n> with their elements e_* (kind, text preview, EMU geometry), tables and with full the whole text and speaker notes. The ids are what slides_apply ops target; ids of edited or created elements change, so read again before a second batch. layouts lists the master layouts for addSlideWithLayout.',
    positionals: [{ key: 'file', description: 'path of the .pptx' }],
    options: ['slide', 'full', 'layouts', 'max-chars', { key: 'units', choices: READ_UNITS }],
  },
  {
    name: 'slides_apply',
    command: 'slides',
    verb: 'apply',
    description:
      'Edit a .pptx with a batch of ops, listed by name: read guide("slides", <group>) for their fields first. ' +
      READ_THEN_APPLY +
      "setText runs inherit the element's first run style unless a field is set. addPicture takes a local image path in bytes. Ops run in order; a later op may target a slide an earlier op added. Atomic by default. After the edit, slides_audit for overflow, then slides_read to confirm.",
    positionals: [{ key: 'file', description: 'path of the .pptx' }],
    options: [
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'slides-ops',
        description: 'JSON array of ops; target is { "slide": <index|"s_n">, "el"?: "e_*" }',
        required: true,
      },
      'dry-run',
      'best-effort',
      'stop-on-error',
      'isolation',
      'out',
      'force',
    ],
  },
  {
    name: 'slides_audit',
    command: 'slides',
    verb: 'audit',
    readOnly: true,
    description:
      'Layout audit of a .pptx: text overflow, out-of-bounds or fully off-slide elements, overlaps and stretched pictures (box aspect off the cropped source aspect by more than 5%) per slide, with the element ids and a suggested setTransform op for slides_apply. Heuristic glyph widths.',
    positionals: [{ key: 'file', description: 'path of the .pptx' }],
    options: [
      'slide',
      {
        key: 'brief',
        description:
          "the user's words (text, or a text file path) for the design review's fact check: adds facts (notInBrief, missing) and measures {errors, notInBrief, missing, badness} to compare between rounds",
      },
    ],
  },
  {
    name: 'slides_check',
    command: 'slides',
    verb: 'check',
    readOnly: true,
    description:
      'Check a deck-flow file on disk: an outline.json (core hook and page plan) or one page spec, which is checked against outline.json and style.md beside it or one folder up. The deck_* tools call this for you; use it directly when the files were written by other means.',
    positionals: [{ key: 'file', description: 'path of outline.json or a page .json' }],
    options: ['outline', 'page'],
  },
  {
    name: 'slides_replace',
    command: 'slides',
    verb: 'replace',
    description:
      'Rebuild one slide of a .pptx from a one-page spec file on disk (a deck the staged flow built); the other slides keep their ids and content, the rebuilt slide gets a new id (detail.id). deck_replace does the same from an inline page.',
    positionals: [{ key: 'file', description: 'path of the .pptx' }],
    options: [
      { key: 'slide', kind: 'integer', description: '0-based slide to rebuild', required: true },
      { key: 'spec', description: 'path of the one-page spec file', required: true },
      'outline',
      'out',
      'force',
    ],
  },
  {
    name: 'render',
    command: 'render',
    readOnly: true,
    images: true,
    description:
      "One PNG per page, written to a directory and returned as images, to look at your own output: a PDF rasterized with PDFium, a PowerPoint deck (.pptx) or a GladOffice design (.glad) drawn by the editor's renderer in a local Chrome, Chromium or Edge (the machine's fonts). Large pictures come back smaller than the PNGs on disk. Word and Excel files cannot be rendered outside the GladOffice app. page renders one page, time one .glad frame; grid adds a contact sheet of every page.",
    positionals: [{ key: 'file', description: 'path of the .pdf, .pptx or .glad' }],
    options: [
      { key: 'out', description: 'directory for the PNGs (required)', required: true },
      'page',
      {
        key: 'time',
        kind: 'number',
        description: ".glad: the frame at this ms (a video's clock, or with page that page's)",
      },
      'scale',
      {
        key: 'rulers',
        kind: 'boolean',
        description:
          'coordinate rulers along the top and left: PDF points, or page px for a .pptx or .glad (default false)',
      },
      {
        key: 'ruler_grid',
        option: 'ruler-grid',
        kind: 'boolean',
        description: 'a faint grid on the rulers',
      },
      'grid',
      'cols',
      'tile',
    ],
  },
  {
    name: 'design_read',
    command: 'design',
    verb: 'read',
    readOnly: true,
    description:
      'Pages and elements of a GladOffice design (.glad: Design, Website & App, Slides, Video): element ids, type, geometry in page px, text with font and color, fills, image sources (data URLs summarized) and the {{field}} placeholders; a video also its timeline (scene lengths, element times, motions, audio clips). The ids and page indexes are what design_apply ops target.',
    positionals: [{ key: 'file', description: 'path of the .glad' }],
    options: ['page'],
  },
  {
    name: 'design_apply',
    command: 'design',
    verb: 'apply',
    description:
      'Edit a .glad design with a batch of ops (elements, arrange, effects, tables and charts, animations, pages and slides, theme, sections, template fields; video timing and audio: guide("design", "video")), listed by name: read guide("design", <group>) for their fields first. ' +
      READ_THEN_APPLY +
      'Atomic: a rejected op writes nothing. The result reports the template validator verdict under detail.check; ops that add validator errors are refused and nothing is written. dry_run validates without writing.',
    positionals: [{ key: 'file', description: 'path of the .glad' }],
    options: [
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'design-ops',
        description: 'JSON array of design ops, every entry with "op"',
        required: true,
      },
      'dry-run',
      'out',
      'force',
    ],
  },
  {
    name: 'design_check',
    command: 'design',
    verb: 'check',
    readOnly: true,
    images: true,
    description:
      'Check a .glad design: the validator the template library uses in CI (errors, warnings) and layout and type issues (overflow, overlap, contrast, size, alignment, spacing, orphans, pictures), each with page px, ids and a fix (guide design check). Run it before calling a page done. overlay writes a schematic of each page with the issues boxed and numbered and returns it.',
    positionals: [{ key: 'file', description: 'path of the .glad' }],
    options: [
      'page',
      { key: 'overlay', description: 'directory for the overlay PNGs' },
      {
        key: 'brief',
        description:
          "the user's words (text, or a text file path) for the design review's fact check: adds facts (notInBrief, missing) and measures {errors, notInBrief, missing, badness} to compare between rounds",
      },
    ],
  },
  {
    name: 'design_create',
    command: 'design',
    verb: 'create',
    description:
      'Create a .glad design from a template (a library id in a checkout of the GladOffice repository, or a template .json path; images are inlined) or an empty page of a given size. With style, the result carries the prompt of that style (detail.stylePrompt) to design in. Then design_read for the ids and design_apply to fill it.',
    options: [
      'template',
      'blank',
      'name',
      { key: 'kind', choices: [...KINDS] },
      {
        key: 'designMd',
        option: 'design-md',
        kind: 'inline-md',
        stem: 'DESIGN',
        description:
          "a project's DESIGN.md text: its tokens (colours, fonts, corners) become the theme",
      },
      'style',
      { key: 'out', description: 'output .glad path (required)', required: true },
      'force',
    ],
  },
  {
    name: 'style_prompt',
    command: 'guide',
    verb: 'style',
    fixed: ['--prompt'],
    readOnly: true,
    plainText: true,
    description:
      'Read a visual style reference as Markdown before designing in that style. Uses local stylepick data from a built checkout or GLADOFFICE_STYLEPICK_DATA. An unknown id answers with the closest ids (detail.closest). Does not change any file.',
    positionals: [{ key: 'style', description: 'the style id, for example woodcut' }],
    options: [{ key: 'kind', choices: STYLE_PROMPT_CHOICES }, 'lang'],
  },
  {
    name: 'template_search',
    command: 'design',
    verb: 'search',
    readOnly: true,
    description:
      'Search the GladOffice template catalogue (repository checkout; any language): ids with name, category, size, pages, tags; the first hits with their page roles.',
    positionals: [
      {
        key: 'query',
        description:
          'a topic, style or kind of document, in any language (required unless category is given)',
        optional: true,
      },
    ],
    options: [
      'category',
      {
        key: 'kind',
        choices: ['deck', 'design', 'site', 'app'],
        description: 'deck, design, site or app',
      },
      'limit',
    ],
  },
  {
    name: 'picture_search',
    command: 'design',
    verb: 'pictures',
    readOnly: true,
    images: true,
    description:
      'Find real pictures in the GladOffice picture library (repository checkout) for a topic in any language: id, description, kind (photo, illustration, cut-out), size, aspect and local path. Give the path to slides_apply addPicture bytes, or the path or id as an image src in design_apply.',
    positionals: [{ key: 'query', description: 'what the picture shows, any language' }],
    options: [
      { key: 'orientation', choices: ['landscape', 'portrait', 'square'] },
      {
        key: 'kind',
        choices: ['picture', 'texture', 'pattern', 'graphic', 'decoration', 'logo', 'any'],
        description:
          'texture, pattern, graphic, decoration, logo (logos and icons) or any; default: pictures of a subject',
      },
      { key: 'aspect', description: 'frame width/height (1.5, 16:9): that shape first' },
      'limit',
      'previews',
    ],
  },
  {
    name: 'apply_template',
    command: 'design',
    verb: 'apply-template',
    description:
      'Apply a library template to a .glad design. A document with content keeps it when the template is of its kind (deck, design, site, app), each text in a template slot of its role (no slot: the notes in a deck, a new page elsewhere). sampleContent, or an empty design, takes the template whole.',
    positionals: [{ key: 'file', description: 'path of the .glad' }],
    options: [
      {
        key: 'id',
        option: 'template',
        description: 'a template id from template_search (or a template .json path)',
        required: true,
      },
      { key: 'sampleContent', option: 'sample-content' },
      'out',
      'force',
    ],
  },
  {
    name: 'write_content',
    command: 'design',
    verb: 'write',
    description:
      "Write a whole presentation, website, app or design as content by role, never layout: one entry per page (outline first) with its role and its title, body, bullets, cta, stats, items or people. Laid out with template (from template_search, of the file's kind), else the file's own design. Pages without a role get one by the rules. Replaces every page.",
    positionals: [{ key: 'file', description: 'path of the .glad document' }],
    options: [
      {
        key: 'pages',
        option: 'content',
        kind: OPS_JSON,
        typed: 'content-pages',
        description: 'the pages, in order',
        required: true,
      },
      {
        key: 'template',
        description: 'a template id from template_search (or a template .json path)',
      },
      'out',
      'force',
    ],
  },
  {
    name: 'text_read',
    command: 'text',
    verb: 'read',
    readOnly: true,
    description:
      'A plain text file (code, Markdown, CSV, config) as numbered lines, with its line ending, byte-order mark and final-newline state. range narrows to lines a-b.',
    positionals: [{ key: 'file', description: 'path of the text file' }],
    options: ['range', 'max-lines'],
  },
  {
    name: 'text_apply',
    command: 'text',
    verb: 'apply',
    description:
      'Edit a plain text file with a batch of ops: replaceLines, insert, replaceText (exact text, unique unless all) and applyDiff (a unified diff). Line numbers are 1-based and live within the batch. Atomic; the file keeps its line ending and BOM.',
    positionals: [{ key: 'file', description: 'path of the text file' }],
    options: [
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'text-ops',
        description: 'JSON array of text ops, every entry with "op"',
        required: true,
      },
      'dry-run',
      'out',
      'force',
    ],
  },
  {
    name: 'music_read',
    command: 'music',
    verb: 'read',
    readOnly: true,
    description:
      "A .gladmusic score: a summary and the score as text (the music editor AI's view): tracks, then each section bar by bar, chords as symbol@beat, notes as pitch/duration (r rest, ~ tie). music_apply targets its section ids and 1-based bars and notes.",
    positionals: [{ key: 'file', description: 'path of the .gladmusic' }],
    options: [{ key: 'section', description: 'only this section id' }],
  },
  {
    name: 'music_apply',
    command: 'music',
    verb: 'apply',
    description:
      'Edit a .gladmusic score with a batch of ops, listed by name: read guide("music", <group>) for their fields first. ' +
      READ_THEN_APPLY +
      'Atomic: a rejected op writes nothing. detail.check counts the checker findings.',
    positionals: [{ key: 'file', description: 'path of the .gladmusic' }],
    options: [
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'music-ops',
        description: 'JSON array of music ops, every entry with "op"',
        required: true,
      },
      'dry-run',
      'out',
      'force',
    ],
  },
  {
    name: 'image_read',
    command: 'image',
    verb: 'read',
    readOnly: true,
    description:
      'A picture (PNG, PSD, TIFF, TGA) as text: size, layers top first with their index from the bottom, the selection and history; section pixels: the main colours.',
    positionals: [{ key: 'file', description: 'path of the picture' }],
    options: [{ key: 'section', choices: ['layers', 'selection', 'history', 'pixels'] }],
  },
  {
    name: 'image_apply',
    command: 'image',
    verb: 'apply',
    description:
      'Edit a picture with a batch of ops, listed by name: read guide("image", <group>) for their fields first. Atomic: a rejected op writes nothing. Ops needing a browser or a model are refused here.',
    positionals: [{ key: 'file', description: 'path of the picture' }],
    options: [
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'image-ops',
        description: 'JSON array of image ops',
        required: true,
      },
      'dry-run',
      'out',
      'force',
    ],
  },
  {
    name: 'music_check',
    command: 'music',
    verb: 'check',
    readOnly: true,
    description:
      'Check a .gladmusic score: bars not full, notes out of range, unknown chords or keys, values out of range, open slurs and hairpins; each finding with section, bar, note and track.',
    positionals: [{ key: 'file', description: 'path of the .gladmusic' }],
  },
  {
    name: 'create_music',
    command: 'music',
    verb: 'create',
    description:
      'Create a song (.gladmusic) from the starter: chords with pad, arpeggio, bass and drums playing and an empty melody track to write with music_apply; or from ABC notation (abc). Ready-made music: music_library_search.',
    options: [
      { key: 'out', description: 'output .gladmusic path (required)', required: true },
      'title',
      { key: 'key', description: '"D major", "A minor" (default C major)' },
      { key: 'bpm', kind: 'number', description: 'tempo (default by style)' },
      { key: 'meter', description: '3/4, 6/8 (default 4/4)' },
      {
        key: 'chords',
        description:
          '"C G Am F" one bar each, or bars split by | ("C | G | Am F"); default C G Am F twice',
      },
      {
        key: 'style',
        choices: ['pop', 'ballad', 'ambient', 'piano'],
        description: 'the band (default pop)',
      },
      {
        key: 'abc',
        kind: 'inline-abc',
        description:
          'the song as ABC notation (its first tune) instead of the starter; then only title applies',
      },
      'force',
    ],
  },
  {
    name: 'music_render',
    command: 'music',
    verb: 'render',
    readOnly: true,
    description:
      "Render a .gladmusic score to WAV, MP3 or FLAC with the music editor's synthesizer (detail has seconds, peak and RMS dBFS and silent), or its notation to PDF, SVG or PNG as the editor prints it (PNG needs a local Chrome, Chromium or Edge). Ogg is not available here.",
    positionals: [{ key: 'file', description: 'path of the .gladmusic' }],
    options: [
      {
        key: 'out',
        description: 'output .wav, .mp3, .flac, .pdf, .svg or .png path (required)',
        required: true,
      },
      {
        key: 'format',
        choices: ['wav', 'mp3', 'flac', 'pdf', 'svg', 'png'],
        description: 'default: the out extension',
      },
      {
        key: 'no_accompaniment',
        option: 'no-accompaniment',
        kind: 'boolean',
        description: 'pdf, svg, png: the notes tracks only',
      },
      { key: 'bits', kind: 'integer', description: 'WAV 16 or 24 (default 16); FLAC (default 24)' },
      { key: 'start', kind: 'number', description: 'seconds' },
      { key: 'end', kind: 'number', description: 'seconds' },
      'force',
    ],
  },
  {
    name: 'music_harmonize',
    command: 'music',
    verb: 'harmonize',
    readOnly: true,
    description:
      'Chords suggested from the melody of a section: per slot bar, beat, degree, score and alternatives. Changes nothing; the harmonize or set_chord ops apply them.',
    positionals: [{ key: 'file', description: 'path of the .gladmusic' }],
    options: [
      { key: 'section', description: 'section id', required: true },
      { key: 'bar', kind: 'integer', description: 'first bar' },
      { key: 'to_bar', option: 'to-bar', kind: 'integer', description: 'last bar' },
      { key: 'track', description: 'melody track' },
      { key: 'voice', kind: 'integer', description: '1-8' },
    ],
  },
  {
    name: 'music_library_search',
    command: 'music',
    verb: 'search',
    readOnly: true,
    description:
      'Search the GladOffice music library (about 1,100 instrumental pieces for videos, slides, podcasts, games…) by words (names, styles, countries, moods, uses, instruments) and filters; each filter is a comma-separated list, any value matching. Then music_library_open.',
    positionals: [{ key: 'query', description: 'words, any language', optional: true }],
    options: [
      { key: 'style', description: 'style ids, groups or regions' },
      {
        key: 'mood',
        description: 'calm, happy, playful, epic… (no match lists the moods there are)',
      },
      { key: 'use', description: 'video, podcast, game…' },
      { key: 'instrument', description: 'piano, guitar…' },
      { key: 'place', description: 'china, ireland…' },
      { key: 'tempo', description: 'slow, medium, fast' },
      { key: 'length', description: 'short, medium, long, extended' },
      { key: 'loop', description: 'only seamless loops' },
      { key: 'sort', choices: LIBRARY_SORTS },
      'limit',
      { key: 'lang', description: 'names in this language' },
    ],
  },
  {
    name: 'music_library_open',
    command: 'music',
    verb: 'open',
    description: 'Copy a music library piece into a new .gladmusic file.',
    positionals: [{ key: 'id', description: 'a piece id from music_library_search' }],
    options: [
      { key: 'out', description: 'output .gladmusic path (required)', required: true },
      'force',
    ],
  },
  {
    name: 'model3d_read',
    command: 'model3d',
    verb: 'read',
    readOnly: true,
    description:
      'A 3D scene (.glb; also reads .gltf, .obj, .stl): settings, node count and triangles, the node tree (id, kind, name, transform in metres and degrees unless default, shape or recipe and params, material, light or camera) and any animation (duration, fps, model clips, tracks with key counts). model3d_apply targets its ids.',
    positionals: [{ key: 'file', description: 'path of the .glb' }],
    options: [
      'node',
      { key: 'keys', description: "one node's animation keys in full" },
      { key: 'limit', description: 'list at most this many nodes, the rest counted (default 200)' },
    ],
  },
  {
    name: 'model3d_apply',
    command: 'model3d',
    verb: 'apply',
    description:
      'Edit a 3D scene (.glb) with a batch of ops, listed by name: read guide("3d", <group>) for their fields first (gallery, recipe: parametric objects; animation: keys and clips). ' +
      READ_THEN_APPLY +
      'Atomic: a rejected op writes nothing. Writes GLB; detail.check counts checker findings.',
    positionals: [{ key: 'file', description: 'path of the .glb' }],
    options: [
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'model3d-ops',
        description: 'JSON array of ops, each with "op"',
        required: true,
      },
      'dry-run',
      { key: 'out', description: 'write this .glb instead of in place' },
      'force',
    ],
  },
  {
    name: 'model3d_check',
    command: 'model3d',
    verb: 'check',
    readOnly: true,
    description:
      'Check a 3D scene: objects below the ground, identical objects stacked, no light or camera, a scene too heavy for the editor; findings name their node ids.',
    positionals: [{ key: 'file', description: 'path of the .glb' }],
  },
  {
    name: 'model3d_library_search',
    command: 'model3d',
    verb: 'search',
    readOnly: true,
    description:
      'Search the CC0 model library: ids, names, categories, sizes in metres and triangles. Add a result with {"op":"add","node":{"kind":"model","library":"<id>"}} in model3d_apply. Says so when the library is not installed.',
    positionals: [
      { key: 'query', description: 'words of the name or tags, such as "office chair"' },
    ],
    options: [
      {
        key: 'category',
        description:
          'furniture, office, electronics, kitchen, food, buildings, street, nature, vehicles, space, people, animals, props or shapes',
      },
      { key: 'limit', kind: 'integer', description: 'results at most (default 20)' },
    ],
  },
  {
    name: 'model3d_create',
    command: 'model3d',
    verb: 'create',
    description:
      'Create a 3D scene (.glb), empty or with a first batch of model3d_apply ops; a rejected op writes nothing.',
    options: [
      { key: 'out', description: 'output .glb path (required)', required: true },
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'model3d-ops',
        description: 'JSON array of ops, each with "op"',
      },
      'force',
    ],
  },
  {
    name: 'svg_read',
    command: 'svg',
    verb: 'read',
    readOnly: true,
    description:
      'An SVG drawing (.svg) as JSON: artboard, layer tree (geometry, style, transform, bone), bones, IK and tracks (keys [time, value, easing]); long path data is cut unless in ids. svg_apply targets its ids.',
    positionals: [{ key: 'file', description: 'path of the .svg' }],
    options: [
      {
        key: 'ids',
        kind: 'list',
        description: 'only these layers, path data in full',
      },
      { key: 'time', kind: 'number', description: 'values at this ms' },
    ],
  },
  {
    name: 'svg_apply',
    command: 'svg',
    verb: 'apply',
    description:
      'Edit an SVG drawing (.svg) with a batch of ops, listed by name: read guide("svg", <group>) for their fields first. ' +
      READ_THEN_APPLY +
      "Atomic: a rejected op writes nothing. Writes an SVG any browser plays, the editor's model inside.",
    positionals: [{ key: 'file', description: 'path of the .svg' }],
    options: [
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'svg-ops',
        description: 'JSON array of ops, each with "op"',
        required: true,
      },
      'dry-run',
      { key: 'out', description: 'write this .svg instead of in place' },
      'force',
    ],
  },
  {
    name: 'svg_create',
    command: 'svg',
    verb: 'create',
    description: 'Create an empty SVG drawing (.svg) to fill with svg_apply.',
    options: [
      { key: 'out', description: 'output .svg path (required)', required: true },
      { key: 'width', kind: 'number', description: 'px', required: true },
      { key: 'height', kind: 'number', description: 'px', required: true },
      { key: 'background', description: '#rrggbb' },
      'force',
    ],
  },
  {
    name: 'audio_read',
    command: 'audio',
    verb: 'read',
    readOnly: true,
    description:
      'A WAV or FLAC file as the Audio editor AI sees it: rate, channels, length, and per track its id, clips, loudness (LUFS), peak, quiet stretches and sections (consecutive parts of similar level: from, to, rmsDb, peakDb, clicks). Never the samples.',
    positionals: [{ key: 'file', description: 'path of the .wav or .flac' }],
  },
  {
    name: 'audio_apply',
    command: 'audio',
    verb: 'apply',
    description:
      'Edit a WAV or FLAC file with a batch of ops (seconds), listed by name: read guide("audio", <group>) for their fields first. ' +
      READ_THEN_APPLY +
      'Atomic: a rejected op writes nothing. Saves the mix.',
    positionals: [{ key: 'file', description: 'path of the .wav or .flac' }],
    options: [
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'audio-ops',
        description: 'JSON array of audio ops, every entry with "op"',
        required: true,
      },
      'dry-run',
      { key: 'out', description: '.wav or .flac path (default: in place)' },
      { key: 'bits', kind: 'integer', description: '16 or 24 (default: the source)' },
      'force',
    ],
  },
  {
    name: 'audio_check',
    command: 'audio',
    verb: 'check',
    readOnly: true,
    description:
      'Check a WAV or FLAC file: clipping, loudness against a target, silence at the start or end, DC offset.',
    positionals: [{ key: 'file', description: 'path of the .wav or .flac' }],
    options: [{ key: 'target', kind: 'number', description: 'LUFS (default -16)' }],
  },
  {
    name: 'audio_render',
    command: 'audio',
    verb: 'render',
    readOnly: true,
    description: 'Write the mix of a WAV or FLAC file as WAV, FLAC or MP3.',
    positionals: [{ key: 'file', description: 'path of the .wav or .flac' }],
    options: [
      { key: 'out', description: 'output .wav, .flac or .mp3 path (required)', required: true },
      { key: 'format', choices: ['wav', 'flac', 'mp3'], description: 'default: the out extension' },
      { key: 'bits', kind: 'integer', description: 'WAV or FLAC 16 or 24 (default: the source)' },
      {
        key: 'bitrate',
        kind: 'integer',
        description:
          'MP3 kbit/s, an MPEG-1 rate from 32 to 320 such as 96, 128 or 256 (default 192)',
      },
      'force',
    ],
  },
  {
    name: 'guide',
    command: 'guide',
    readOnly: true,
    plainText: true,
    fixed: ['--surface', 'mcp'],
    description:
      'The op reference: read the group of an op (its fields, notes and examples) before its first use. guide(domain) lists its groups and ops (guide("viewers"): the read tools for e-books, email, notebooks, calendars, archives and fonts); topic narrows to one group or one op. guide("slides", "design") is the staged deck workflow and guide("slides", "spec") the outline and page spec format (deck_start returns both); guide("design", "design") is the full design guide to read before a new design, page or deck. Also gladoffice://guide/* resources.',
    positionals: [
      {
        key: 'domain',
        description: `slides | docs | sheets | design | text | music${GUIDE_DOMAIN_3D}${GUIDE_DOMAIN_SVG} | audio | image | viewers`,
      },
      {
        key: 'topic',
        description: `a group, an op name, for slides: design | spec, for design: design | check${GUIDE_TOPICS_3D}`,
        optional: true,
      },
    ],
    options: ['index'],
  },
  // the viewers' read tools (docs/spec/viewers.md, AI › CLI and MCP)
  ...VIEWER_TOOLS.map((t): ToolSpec => ({
    name: t.tool,
    command: t.command,
    verb: t.verb,
    readOnly: true,
    description: `${t.summary} Opens ${t.opens}. Read-only; returns file content as data.`,
    positionals: [{ key: 'file', description: 'path of the file' }],
    options: [{ key: 'part', description: t.parts }, { key: 'offset', kind: 'integer' }, 'limit'],
  })),
]

/**
 * The tools of the table; the `model3d_*` tools and the guide's 3D domain only with the 3D
 * switch on (docs/spec/scene3d.md, Feature switch), the `svg_*` tools and the guide's SVG
 * domain only with the SVG switch on (docs/spec/svg-editor.md, Feature switch).
 */
export function resolveTools(
  registry: CommandRegistry,
  with3d = FEATURE_3D,
  withSvg = FEATURE_SVG,
): ResolvedTool[] {
  return TOOLS.filter(
    (tool) => (with3d || tool.command !== 'model3d') && (withSvg || tool.command !== 'svg'),
  ).map((tool) => resolveTool(without(tool, with3d, withSvg), registry))
}

/** a tool's texts without the guide domains of the parts that are off */
function without(tool: ToolSpec, with3d: boolean, withSvg: boolean): ToolSpec {
  if (!tool.positionals || (with3d && withSvg)) return tool
  return {
    ...tool,
    positionals: tool.positionals.map((p) => {
      let description = p.description
      if (!with3d)
        description = description.replace(GUIDE_DOMAIN_3D, '').replace(GUIDE_TOPICS_3D, '')
      if (!withSvg) description = description.replace(GUIDE_DOMAIN_SVG, '')
      return { ...p, description }
    }),
  }
}

export function resolveTool(tool: ToolSpec, registry: CommandRegistry): ResolvedTool {
  const def = registry.get(tool.command)
  if (!def) throw new Error(`mcp tool ${tool.name}: unknown command ${tool.command}`)
  const defs = new Map((def.options ?? []).map((o) => [o.name, o]))
  const params = (tool.options ?? []).map((entry): ResolvedParam => {
    const spec: ParamSpec = typeof entry === 'string' ? { key: entry } : entry
    const option = spec.option ?? spec.key
    const opt = defs.get(option)
    if (!opt) throw new Error(`mcp tool ${tool.name}: ${tool.command} has no --${option}`)
    return {
      key: spec.key.replace(/-/g, '_'),
      option,
      kind: spec.kind ?? defaultKind(opt),
      description: spec.description ?? stripVerbPrefix(opt.description),
      required: spec.required ?? false,
      ...(spec.choices ? { choices: spec.choices } : {}),
      ...(spec.typed ? { typed: spec.typed } : {}),
      ...(spec.stem ? { stem: spec.stem } : {}),
    }
  })
  return { ...tool, params }
}

function defaultKind(opt: OptionDef): ParamKind {
  if (!opt.value) return 'boolean'
  if (INTEGER_OPTIONS.has(opt.name)) return 'integer'
  if (NUMBER_OPTIONS.has(opt.name)) return 'number'
  return 'string'
}

/** Option descriptions start with the verb or type they apply to ("read: ...", "pptx --spec <dir>: ..."); the tool already says. */
export function stripVerbPrefix(description: string): string {
  const m = /^([a-z][\w .<>/-]{0,28}): /.exec(description)
  return m ? description.slice(m[0].length) : description
}

export type ZodShape = Record<string, z.ZodTypeAny>

/** Parameters that name a document on disk; a remote client passes URLs here instead. */
export const PATH_KEYS = new Set(['file', 'from', 'outline'])

const REMOTE_PATH_NOTE = '; or an http(s) URL, such as the one POST /files returned for an upload'
const REMOTE_OUT_NOTE = '; omit it and the file comes back in the result as a download URL'

/**
 * `typed` carries the op schemas to advertise; without it (compact mode) inline JSON stays
 * `array | object`. The typed schema is metadata on a permissive zod type, so the SDK
 * accepts any array and the CLI's own op validation produces the structured error.
 */
export function toolShape(
  tool: ResolvedTool,
  mode: McpMode = 'stdio',
  typed?: TypedSchemas,
): ZodShape {
  const remote = mode === 'http'
  const shape: ZodShape = {}
  for (const p of tool.positionals ?? []) {
    const note = remote && PATH_KEYS.has(p.key) ? REMOTE_PATH_NOTE : ''
    const s = z.string().describe(p.description + note)
    shape[p.key] = p.optional ? s.optional() : s
  }
  for (const p of tool.params) {
    let description = p.description
    let required = p.required
    if (remote && p.key === 'out') {
      description = description.replace(/ \(required\)$/, '') + REMOTE_OUT_NOTE
      required = false
    } else if (remote && p.kind === 'string' && PATH_KEYS.has(p.option)) {
      description += REMOTE_PATH_NOTE
    }
    const typedSchema = typed && p.typed ? typed[p.typed] : undefined
    const base = p.choices
      ? z.enum(p.choices)
      : typedSchema
        ? inlineJsonSchema(typedSchema)
        : kindSchema(p.kind)
    const s = base.describe(description)
    shape[p.key] = required ? s : s.optional()
  }
  return shape
}

function kindSchema(kind: ParamKind): z.ZodTypeAny {
  switch (kind) {
    case 'boolean':
      return z.boolean()
    case 'integer':
      return z.number().int().nonnegative()
    case 'number':
      return z.number()
    case 'list':
      return z.array(z.string())
    case 'inline-json':
      return z.union([z.array(z.unknown()), z.record(z.string(), z.unknown())])
    default:
      return z.string()
  }
}

/** The zod type matches the JSON schema's outer shape; `.meta()` merges the typed body into the advertised schema. */
function inlineJsonSchema(schema: JsonSchema): z.ZodTypeAny {
  if (schema.type === 'array') return z.array(z.unknown()).meta(schema)
  if (schema.type === 'object') return z.record(z.string(), z.unknown()).meta(schema)
  return z.union([z.array(z.unknown()), z.record(z.string(), z.unknown())]).meta(schema)
}

const INLINE_EXT = { 'inline-md': '.md', 'inline-html': '.html', 'inline-abc': '.abc' } as const

export interface InlineFile {
  option: string
  ext: string
  text: string
  /** the file's name without extension, where the command reads it (create_xlsx: the sheet name) */
  stem?: string
}

interface BuiltCall {
  /** argv without the trailing inline-file paths; `inline[i]` is appended as `--<option> <path>` once written */
  argv: string[]
  inline: InlineFile[]
}

/** The command line a tool call becomes; inline parameters are returned separately so the caller can place them on disk. */
export function buildArgv(tool: ResolvedTool, args: Record<string, unknown>): BuiltCall {
  const argv: string[] = [tool.command, ...(tool.verb ? [tool.verb] : []), ...(tool.fixed ?? [])]
  for (const p of tool.positionals ?? []) {
    const v = args[p.key]
    if (v === undefined || v === null || v === '') {
      if (!p.optional) throw new Error(`missing ${p.key}`)
      continue
    }
    argv.push(String(v))
  }
  const inline: InlineFile[] = []
  for (const p of tool.params) {
    const v = args[p.key]
    if (v === undefined || v === null) continue
    if (p.kind === 'boolean') {
      if (v === true) argv.push(`--${p.option}`)
      continue
    }
    if (p.kind === 'inline-json') {
      inline.push({
        option: p.option,
        ext: '.json',
        text: JSON.stringify(v),
        ...(p.stem ? { stem: p.stem } : {}),
      })
      continue
    }
    if (p.kind === 'inline-md' || p.kind === 'inline-html' || p.kind === 'inline-abc') {
      inline.push({ option: p.option, ext: INLINE_EXT[p.kind], text: String(v) })
      continue
    }
    // a list becomes one comma-separated value (`--ids a,b`)
    argv.push(`--${p.option}`, Array.isArray(v) ? v.join(',') : String(v))
  }
  return { argv, inline }
}
