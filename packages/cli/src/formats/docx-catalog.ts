// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The Word op catalog for the CLI and the MCP server (docx.ts).
import { CHART_COLOR_ALIASES } from '@gladoffice/platform/chart-colors'
import { camelCase, snakeCase } from '@gladoffice/platform/op-catalog'
import {
  signatureFromSchema,
  withFingerprint,
  type JsonSchema,
  type OpCatalog,
  type OpEntry,
} from '../op-catalog'
import { DESIGN_MD_NOTE } from './design-md'
import { DOC_INFO_OP, docInfoEntry } from './doc-info'
import { TEXTS_OP, writeTextsEntry } from './office-texts'
import { docsModules } from './docx'
import { REFERENCE_OPS, referenceNote, referenceSchemas } from './docx-references'

const CONTENT_OPS = [
  'insert_content',
  'replace_blocks',
  'insert_image',
  'insert_picture',
  'insert_text_box',
  'insert_chart',
  'edit_chart',
  'insert_smart_art',
  'edit_smart_art',
  'set_header_footer',
  'set_page_setup',
  'insert_section_break',
  'set_watermark',
  'define_style',
  'add_comment',
  'reply_comment',
  'resolve_comment',
  'edit_comment',
  'accept_changes',
  'reject_changes',
  'insert_footnote',
  'insert_endnote',
  'edit_note',
  'delete_note',
  'delete_comment',
  'find_text',
  'insert_break',
  'set_design',
  'replace_picture',
  'crop_picture',
] as const

type ContentTool = (typeof CONTENT_OPS)[number]

/** the ops that only read: a batch of these writes no file back */
export const READING_OPS: ReadonlySet<string> = new Set(['listSources', 'findText'])

/**
 * The content ops are the in-app tools, named in camelCase like the block ops
 * (docs/spec/agent-editors.md, Op aliases): `insertContent` runs the tool `insert_content`,
 * and the tool's own name stays accepted.
 */
const CONTENT_BY_OP = new Map<string, ContentTool>(
  CONTENT_OPS.map((tool) => [camelCase(tool), tool]),
)

/** The in-app tool a docs op runs: a content op's tool name, else the name itself. */
export const docsToolName = (op: string): string => CONTENT_BY_OP.get(op) ?? op

/** defineStyle's paragraph takes setParagraphFormat's spelling too */
const CONTENT_FIELD_ALIASES: Partial<Record<ContentTool, Record<string, string>>> = {
  define_style: { 'paragraph.indentFirstLine': 'firstLineIndent' },
  insert_chart: CHART_COLOR_ALIASES,
}

const CONTENT_NOTES: Record<ContentTool, string> = {
  insert_content:
    'new blocks after an index (-1 = start of document; omitted = end of document); the tags html may hold: `gladoffice guide docs content`',
  replace_blocks:
    "rewrite a block range; the new blocks inherit the replaced blocks' paragraph and text formatting",
  insert_image:
    'url is a local path (absolute, or relative to the current directory then to the ops file), a data: URL or an http(s) URL; png/jpg/gif (webp becomes png or jpg); scaled down to maxWidthPx; appended when afterBlockIndex is omitted',
  insert_picture:
    'sized / floating variant of insertImage (same url forms); width/height/float offsets take "2.54cm", "1in", "72pt", "96px" or points; float.anchor paragraph|page|margin, float.wrap square|tight|topAndBottom|behind|inFront',
  insert_text_box:
    'floating text box anchored after a block; x/y/width/height in cm/in/pt/px; anchor paragraph (default) or page; wrap topAndBottom (text resumes below) or none',
  set_watermark:
    'watermark behind every page, written into the page header (Word Design > Watermark): gray text (color "#RRGGBB", opacity 0-1, diagonal true/false) or a picture (image = local path / data: / http(s) URL; scale percent, default fits the margins; washout true/false); text null or image null removes it',
  define_style:
    'create or patch a style in styles.xml; only the given fields change; put it on paragraphs with the block op { op: "applyStyle", target, styleId }; `gladoffice docs read --styles` lists ids',
  insert_chart:
    'native Word chart; values per series match the categories; appended when afterBlockIndex is omitted',
  edit_chart:
    'change the data of a chart block (`gladoffice docs read` lists blocks with kind "chart"); counts must match the original, null keeps a position',
  insert_smart_art:
    'SmartArt diagram, mind map or flowchart from an outline (items {text, level}, or outline as text), saved as Word SmartArt drawn by our layout; appended when afterBlockIndex is omitted',
  edit_smart_art:
    'node ops on a SmartArt block, in order: add {after?, text?, child?}, remove/promote/demote/moveUp/moveDown {id}, move {id, to}, collapse/expand {id}, setText {id, text}, setLayout {layout}, setPicture {id, picture} (a PNG, JPEG or GIF data:image URL, or null), setKind {id, kind}, setLabel {id, text}, link {id, to, text?}, unlink {id, to}, setOutline {text}; `gladoffice docs read` lists its node ids',
  set_header_footer:
    '\\n between lines; {PAGE} {NUMPAGES} {DATE} {TIME} become fields; "" clears; align and font {bold,italic,underline,fontSize,fontFamily,color} apply to every line; view first/even switches that variant on, off: true off; section N (header default 0, footer last); linkToPrevious true/false (text optional); image (path or URL) adds a picture line, at most 48 pt high, placed by align; `gladoffice docs read --header-footer` shows the text',
  set_page_setup:
    'paper (A3/A4/A5/B5/Letter/Legal/Tabloid) or width/height, orientation, margins {top,right,bottom,left,header,footer,gutter}, columns {count,spacing}, titlePg, pageNumberStart/pageNumberFormat; lengths as "2.54cm" / "1in" / "72pt" or twips; section or blockIndex picks one section, neither = all; `gladoffice docs read --sections` lists them. A break occupies a block index.',
  insert_section_break:
    'the blocks after afterBlockIndex become a new section (a copy of the current setup, then change it with setPageSetup section: N); type nextPage (default) / continuous / evenPage / oddPage',
  add_comment:
    'new thread on a block, or on an exact text span inside it (occurrence picks one of several matches); the document text is untouched; author defaults to --author, else "AI Assistant"',
  reply_comment: 'ids from `gladoffice docs read --comments`; replies attach to the thread root',
  resolve_comment:
    'ids from `gladoffice docs read --comments`; reopen: true opens a resolved thread again',
  edit_comment:
    'new text for a comment or reply (id from `gladoffice docs read --comments`); author, anchor and replies stay',
  accept_changes:
    'selector: all: true, ids from `gladoffice docs read --revisions` (positional, re-read after every edit), or author / type / blockIndex / blockRange / before; insertions become plain text, deleted text goes',
  reject_changes:
    'same selector as acceptChanges; inserted text goes, deleted text comes back, formatting reverts',
  insert_footnote:
    'a superscript reference mark goes into blockIndex (right after afterText, else at the block end) and the note text prints at the page bottom; `gladoffice docs read --notes` lists notes',
  insert_endnote: 'like insertFootnote, but the note text collects at the end of the document',
  edit_note:
    'findReplace inside one footnote or endnote (id from `gladoffice docs read --notes`; kind only when a footnote and an endnote share the id): every occurrence of find becomes replace, the note keeps its id, reference mark and formatting; matchCase defaults to true',
  delete_note:
    'kind footnote|endnote and an id from `gladoffice docs read --notes`; removes the reference mark too',
  delete_comment:
    'removes the comment and its anchor; a thread root with replies needs withReplies: true, a reply id removes just that reply',
  find_text:
    'lists the matches of a text or pattern with their block index, table cell, offset and occurrence, as the Find panel searches; changes nothing, and a batch of only findText writes no file back',
  insert_break:
    'Layout › Breaks inside a block: page, column, textWrapping or line, after afterText or at the block end',
  set_design:
    'Design tab: page color ("#RRGGBB", null = none) and theme presets by English name (theme, or themeFonts / themeColors); an unknown name lists the presets',
  replace_picture:
    'Change Picture: new bytes for the picture block at blockIndex, or for picture pictureIndex (from 0) in the text block at blockIndex (url = local path, data: URL or http(s) URL of a png/jpg/gif); the picture keeps its width, wrapping and position',
  crop_picture:
    'Picture › Crop: the cut-away part is removed from the image (a JPEG is cut with the local Chrome, Chromium or Edge); a picture in a text block takes pictureIndex as replace_picture; the picture keeps its width, wrapping and position',
}

/** Worked examples per op (docs/spec/agent-editors.md, Guide completeness), shown in the guide. */
const EXAMPLES: Record<string, string[]> = {
  setParagraphFormat: [
    '{"op":"setParagraphFormat","target":{"blockIndexes":[1]},"spaceAfter":"12pt","lineSpacing":1.15,"indentFirstLine":"0.5cm"}',
    '{"op":"setParagraphFormat","target":{"nodeType":"paragraph"},"indentFirstLine":"2ch","spaceBefore":"0.5line"}',
  ],
  setFont: [
    '{"op":"setFont","target":{"nodeType":"heading"},"color":"#1F4E79","fontSize":20}',
    '{"op":"setFont","target":{"nodeType":"table","cells":{"row":0,"col":0,"colEnd":1}},"bold":true,"color":"#FFFFFF"}',
  ],
  insertTableRow: ['{"op":"insertTableRow","target":{"nodeType":"table"},"row":0,"count":2}'],
  setTableCell: [
    '{"op":"setTableCell","target":{"nodeType":"table"},"row":0,"col":0,"text":"Zone pilote"}',
  ],
  insert_content: [
    '{"op":"insertContent","html":"<p>A closing paragraph.</p>","afterBlockIndex":0}',
  ],
  set_page_setup: [
    '{"op":"setPageSetup","paper":"A4","margins":{"top":"2.5cm","bottom":"2.5cm","left":"1in","right":"1in"}}',
  ],
  insert_picture: ['{"op":"insertPicture","url":"photo.png","width":"4cm","afterBlockIndex":1}'],
  addSource: [
    '{"op":"addSource","type":"JournalArticle","title":"Tidal energy","author":"Lee, Ana","year":"2024"}',
  ],
  insertCitation: [
    '[{"op":"addSource","title":"Tidal energy","author":"Lee, Ana","year":"2024"},{"op":"insertCitation","tag":"LeeAna2024","blockIndex":1,"afterText":"words"}]',
  ],
  markIndexEntry: ['{"op":"markIndexEntry","term":"tidal range","blockIndex":1}'],
}

const AFTER_BLOCK_INDEX =
  'insert after this block index (0-based); -1 = start of document; omitted = end of document'

const INSERT_IMAGE_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    url: {
      type: 'string',
      description:
        'local path, data: URL or http(s) URL of a png/jpg/gif (webp becomes png or jpg)',
    },
    maxWidthPx: { type: 'integer', minimum: 1, description: 'maximum width in px, default 480' },
    afterBlockIndex: { type: 'integer', minimum: -1, description: AFTER_BLOCK_INDEX },
  },
  required: ['url'],
}

/** insert_picture / replace_picture / set_watermark headless: the in-app schema, with the image source widened to local paths */
function insertPictureSchema(tool: JsonSchema, key: 'url' | 'image' = 'url'): JsonSchema {
  const copy = cliToolSchema(tool)
  const src = copy.properties?.[key]
  if (src)
    src.description =
      key === 'url'
        ? 'local path, data: URL or http(s) URL of a png/jpg/gif'
        : 'picture watermark: local path, data: URL or http(s) URL of a png/jpg/gif, centered behind the body; null removes the watermark'
  return copy
}

/** The in-app tool schemas describe the cursor default; headless, an omitted position appends. */
function cliToolSchema(schema: JsonSchema): JsonSchema {
  const copy = JSON.parse(JSON.stringify(schema)) as JsonSchema
  const props = copy.properties
  if (props?.afterBlockIndex) {
    props.afterBlockIndex.description = AFTER_BLOCK_INDEX
    props.afterBlockId = { type: 'string', description: BLOCK_ID('afterBlockIndex') }
  }
  // a block index moves when blocks are added before it; the id from docs read does not
  if (props?.blockIndex) {
    props.blockId = { type: 'string', description: BLOCK_ID('blockIndex') }
    if (copy.required) copy.required = copy.required.filter((key) => key !== 'blockIndex')
  }
  return copy
}

const BLOCK_ID = (index: string) =>
  `the block's id from docs read (8 hex digits), instead of ${index}; it does not move when blocks are added or removed`

/** reply_comment headless takes the reply's author (the in-app reply is always the assistant's). */
function withReplyAuthor(schema: JsonSchema): JsonSchema {
  schema.properties = {
    ...schema.properties,
    author: { type: 'string', description: 'reply author, default --author, else "AI Assistant"' },
  }
  return schema
}

/** The engine signatures read `{ op: "name", fields }  // note`; the catalog keeps the two apart. */
function splitSignature(signature: string): { signature: string; note?: string } {
  const [sig, note] = signature.split(/\s+\/\/\s+/, 2)
  const fields = sig!.replace(/^\{\s*op:\s*"[^"]+",\s*/, '{ ')
  return note ? { signature: fields, note } : { signature: fields }
}

export async function docsCatalog(): Promise<{ catalog: OpCatalog; htmlRules: string }> {
  const mods = await docsModules()
  const block: OpEntry[] = mods.ops.opCatalog().map((d) => ({
    op: d.name,
    group: 'block',
    ...splitSignature(d.signature),
    target: d.target,
    keys: [...d.keys],
    ...(EXAMPLES[d.name] ? { examples: EXAMPLES[d.name] } : {}),
    ...(d.fieldAliases ? { fieldAliases: d.fieldAliases } : {}),
  }))
  const tools = new Map(mods.tools.AGENT_TOOLS.map((t) => [t.name, t]))
  const content: OpEntry[] = CONTENT_OPS.map((op) => {
    const tool = tools.get(op)
    if (!tool && op !== 'insert_image') throw new Error(`docs op catalog: no tool named ${op}`)
    const schema =
      op === 'insert_image'
        ? INSERT_IMAGE_SCHEMA
        : op === 'insert_picture' || op === 'replace_picture'
          ? insertPictureSchema(tool!.inputSchema as JsonSchema)
          : op === 'set_watermark'
            ? insertPictureSchema(tool!.inputSchema as JsonSchema, 'image')
            : op === 'reply_comment'
              ? withReplyAuthor(cliToolSchema(tool!.inputSchema as JsonSchema))
              : cliToolSchema(tool!.inputSchema as JsonSchema)
    const fieldAliases = CONTENT_FIELD_ALIASES[op]
    return {
      op: camelCase(op),
      group: 'content',
      signature: signatureFromSchema(schema, []),
      note: CONTENT_NOTES[op],
      schema,
      ...(op === 'set_page_setup'
        ? {
            doc: 'To put original block 1 alone in two columns, insert a continuous break after block 0. The break becomes block 1 and moves the original paragraph to block 2. Insert the second continuous break after block 2, then use `setPageSetup {blockIndex: 2, columns: {count: 2}}`. Re-read with `docs read --sections` and confirm column counts 1, 2, 1.',
          }
        : {}),
      ...(EXAMPLES[op] ? { examples: EXAMPLES[op] } : {}),
      ...(fieldAliases ? { fieldAliases } : {}),
    }
  })
  // a DESIGN.md as the theme (docs/spec/stylepick.md 8.1)
  const designMd: JsonSchema = {
    type: 'object',
    properties: {
      op: { const: 'importDesignMd' },
      markdown: { type: 'string', description: "the DESIGN.md file's text" },
    },
    required: ['op', 'markdown'],
  }
  content.push({
    op: 'importDesignMd',
    group: 'content',
    signature: signatureFromSchema(designMd),
    note: DESIGN_MD_NOTE,
    schema: designMd,
  })
  // the file's Info (docs/spec/document-info.md, CLI and MCP)
  content.push(docInfoEntry('content'))
  content.push(writeTextsEntry('content'))
  // the References tab (docx-references.ts)
  const refSchemas = referenceSchemas(mods.referenceTools.REFERENCE_TOOLS)
  const references: OpEntry[] = REFERENCE_OPS.map((op) => {
    const schema = cliToolSchema(refSchemas[op]!)
    return {
      op,
      group: 'references',
      signature: signatureFromSchema(schema, []),
      note: referenceNote(op),
      schema,
      ...(EXAMPLES[op] ? { examples: EXAMPLES[op] } : {}),
    }
  })
  const groups = [
    {
      name: 'block',
      summary: 'edits of existing blocks, addressed by target',
      ops: block.map((o) => o.op),
    },
    {
      name: 'content',
      summary:
        'new content, pictures, text boxes, charts, header/footer, page setup, breaks, design, watermark, styles, comments, tracked changes, footnotes, find, a translation',
      ops: [...CONTENT_OPS.map(camelCase), 'importDesignMd', DOC_INFO_OP, TEXTS_OP],
    },
    {
      name: 'references',
      summary: 'citation sources, citations, bibliography, table of contents refresh, index',
      ops: REFERENCE_OPS,
    },
  ]
  return {
    catalog: withFingerprint(
      opNames({ domain: 'docs' as const, groups, ops: [...block, ...content, ...references] }),
    ),
    htmlRules: opNames(mods.protocol.HTML_RULES),
  }
}

const CONTENT_TOOLS = [...CONTENT_OPS, ...REFERENCE_OPS.map(snakeCase)].join('|')
const CONTENT_TOOL = new RegExp(`\\b(${CONTENT_TOOLS})\\b`, 'g')

/**
 * The texts shared with the in-app agent name its tools (`define_style`); the guide names
 * the ops a batch takes (`defineStyle`), every string of the catalog included, and so do
 * the References ops' refusals (never their answers, which hold the document's own tags).
 */
export function opNames<T>(value: T): T {
  if (typeof value === 'string') return value.replace(CONTENT_TOOL, camelCase) as T
  if (Array.isArray(value)) return value.map(opNames) as T
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, opNames(v)])) as T
  return value
}
