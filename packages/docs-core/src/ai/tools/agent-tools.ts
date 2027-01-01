// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { AgentToolDef } from '../../shared/ipc'
import { DIAGRAM_LAYOUTS, OUTLINE_SYNTAX } from '@gladoffice/diagram-core'
import { opNames } from '../ops'
import { FIND_TEXT_TOOL } from '../find-tool'
import { CROP_PICTURE_TOOL, REPLACE_PICTURE_TOOL } from '../picture-tools'
import { INSERT_BREAK_TOOL } from '../break-tool'
import { SET_DESIGN_TOOL } from '../design-tool'
import { SET_TRACK_CHANGES_TOOL } from '../track-mode'
import { PAGE_SETUP_TOOL, SECTION_BREAK_TOOL } from '../page-setup'
import {
  INSERT_PICTURE_TOOL,
  INSERT_TEXT_BOX_TOOL,
  LENGTH_DESC,
  SET_WATERMARK_TOOL,
} from '../floating-ops'
import { DEFINE_STYLE_TOOL, LIST_STYLES_TOOL } from '../style-ops'

const revisionSelectorSchema: AgentToolDef['inputSchema'] = {
  type: 'object',
  properties: {
    all: {
      type: 'boolean',
      description: 'true = every change, also in headers, notes, text boxes and styles',
    },
    ids: {
      type: 'array',
      items: { type: 'string' },
      description: 'revision ids from read_revisions (r1, r2, …)',
    },
    author: { type: 'string', description: 'only changes by this author (case-insensitive)' },
    type: {
      type: 'string',
      enum: ['insertion', 'deletion', 'formatting', 'move'],
      description: 'only changes of this type',
    },
    blockIndex: {
      type: 'integer',
      minimum: 0,
      description: 'only changes inside this block (0-based index)',
    },
    blockRange: {
      type: 'array',
      items: { type: 'integer', minimum: 0 },
      minItems: 2,
      maxItems: 2,
      description: '[from, to] block indexes (0-based), inclusive',
    },
    before: {
      type: 'string',
      description: 'ISO date; only changes recorded before it (no Z: by the clock of their dates)',
    },
  },
  required: [],
}

export const AGENT_TOOLS: AgentToolDef[] = [
  {
    name: 'get_document_context',
    description:
      'Latest state of the document: block list (index|type|content preview), full-text stats (word/character counts) and the current selection.',
    inputSchema: {
      type: 'object',
      properties: {
        texts: {
          type: 'integer',
          description: 'texts from this one (0) on, for writeTexts',
        },
      },
      required: [],
    },
  },
  {
    name: 'read_blocks',
    description:
      'Read the full content of a block range (restricted HTML). Block list previews are truncated: you must read the full text here before rewriting. ' +
      'Long ranges are paged: a truncated result says which offset to continue from.',
    inputSchema: {
      type: 'object',
      properties: {
        startBlockIndex: {
          type: 'integer',
          minimum: 0,
          description: 'start block index (0-based, inclusive)',
        },
        endBlockIndex: {
          type: 'integer',
          minimum: 0,
          description: 'end block index (0-based, inclusive)',
        },
        offset: {
          type: 'integer',
          description: 'character offset to continue a truncated read (default 0)',
        },
      },
      required: ['startBlockIndex', 'endBlockIndex'],
    },
  },
  FIND_TEXT_TOOL,
  {
    name: 'insert_content',
    description:
      'Insert new content at a given position (restricted HTML, may contain multiple blocks). For writing/continuing/generating new content; to rewrite existing content use replace_blocks.',
    inputSchema: {
      type: 'object',
      properties: {
        html: { type: 'string', description: 'restricted HTML fragment to insert' },
        afterBlockIndex: {
          type: 'integer',
          minimum: -1,
          description:
            'insert after this block index; -1 = start of document; omitted = after the block containing the cursor',
        },
      },
      required: ['html'],
    },
  },
  {
    name: 'write_document',
    description:
      '[For long new content: a whole document, a chapter, a full report, article or translation] Hands the writing to the system writer, which streams restricted HTML straight into the document while the user watches. Give a concrete plan (title, section outline with the key points of each, tone, target length) and put every fact, figure, name and quote the text must use into context — the writer sees only the plan and context, not the conversation. Omit afterBlockIndex on a blank document; on one with content, pass it to insert after that block, or replaceDocument=true when the user asked to rewrite everything.',
    inputSchema: {
      type: 'object',
      properties: {
        plan: {
          type: 'string',
          description: 'title, section outline with key points per section, tone, target length',
        },
        title: { type: 'string', description: 'document/chapter title, when there is one' },
        context: {
          type: 'string',
          description:
            'reference material: facts, figures, quotes and sources gathered from the conversation and attachments',
        },
        afterBlockIndex: {
          type: 'integer',
          minimum: -1,
          description:
            'insert after this block index (-1 = document start); omitted = whole document',
        },
        replaceDocument: {
          type: 'boolean',
          description:
            'true replaces all existing content (only when the user asked for a rewrite)',
        },
      },
      required: ['plan'],
    },
  },
  {
    name: 'replace_blocks',
    description:
      "Replace a block range with new content (restricted HTML). For rewriting/translating/condensing/expanding existing content; the new block count may differ from the old. New blocks inherit the replaced blocks' paragraph and text formatting (font, size, color, indent, spacing, alignment) automatically, and a rewritten <table> keeps the old table's column widths, borders, shading and cell formatting (unchanged cells keep their content).",
    inputSchema: {
      type: 'object',
      properties: {
        startBlockIndex: {
          type: 'integer',
          minimum: 0,
          description: 'start block index (0-based, inclusive)',
        },
        endBlockIndex: {
          type: 'integer',
          minimum: 0,
          description: 'end block index (0-based, inclusive)',
        },
        html: { type: 'string', description: 'replacement restricted HTML fragment' },
      },
      required: ['startBlockIndex', 'endBlockIndex', 'html'],
    },
  },
  {
    name: 'replace_selection',
    description:
      "Replace exactly the user's selected text (the <sel>…</sel> span in the context) with new inline content, leaving the rest of the block untouched. For rewording/translating/correcting a selected phrase or sentence inside a paragraph. The new text inherits the selection's formatting unless the fragment styles it. Requires a range selection inside one paragraph/heading/list item; for whole blocks or several blocks use replace_blocks.",
    inputSchema: {
      type: 'object',
      properties: {
        html: {
          type: 'string',
          description:
            'replacement inline content: plain text or restricted inline HTML (strong em u s sup sub a br formula)',
        },
      },
      required: ['html'],
    },
  },
  {
    name: 'apply_ops',
    description:
      `Run a list of formatting/structure ops as one atomic transaction (read guide ops for their fields first): ${[...opNames(), 'importDesignMd', 'setDocumentInfo', 'writeTexts'].join(', ')}. ` +
      'Each op is a flat { op, target?, ...fields } object; fields are patches (present = set, null = clear, absent = untouched). Any invalid op rejects the whole batch with its usage line.',
    inputSchema: {
      type: 'object',
      properties: {
        ops: {
          type: 'array',
          description:
            'ops executed in order, e.g. [{"op":"setFont","target":{"nodeType":"docHeading"},"color":"#FF0000"}]',
          items: { type: 'object' },
        },
        dryRun: {
          type: 'boolean',
          description: 'validate and return the plan without changing the document',
        },
      },
      required: ['ops'],
    },
  },
  {
    name: 'check_accessibility',
    description:
      "What keeps the document from readers who hear it or see little: alternative text, headings, table headers, contrast, links, language, title. Each finding has its block and, where one is certain, the apply_ops op that settles it; setAltText needs your words or the user's.",
    inputSchema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'read_revisions',
    description:
      'List every pending tracked revision (insertions, deletions, formatting/move/table changes) with its id, type, author, date, block index, the affected text and, for formatting changes, what changed. A change keeps its id until it is edited.',
    inputSchema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'accept_changes',
    description:
      'Accept pending tracked changes: insertions become plain text, deleted text disappears, new formatting stays. Select with all: true, ids from read_revisions, or any combination of author / type / blockIndex / blockRange / before. Only when the user asks to accept changes.',
    inputSchema: revisionSelectorSchema,
  },
  {
    name: 'reject_changes',
    description:
      'Reject pending tracked changes: inserted text disappears, deleted text is restored, formatting goes back to what it was. Same selector as accept_changes. Only when the user asks to reject changes.',
    inputSchema: revisionSelectorSchema,
  },
  SET_TRACK_CHANGES_TOOL,
  {
    name: 'read_comments',
    description:
      'List all comment threads (including resolved ones) with ids, authors, anchored block indexes and anchor text. Unresolved threads already ride along in the message context; use this for the full picture.',
    inputSchema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'reply_comment',
    description:
      "Add a reply to a comment thread: before making a requested change (summarize the change; a reply needs the comment's anchor, which rewriting the anchored text removes), or to answer/ask back when the comment is a question or is ambiguous.",
    inputSchema: {
      type: 'object',
      properties: {
        parentId: { type: 'string', description: 'id of the comment thread to reply to' },
        text: { type: 'string', description: 'reply text' },
      },
      required: ['parentId', 'text'],
    },
  },
  {
    name: 'resolve_comment',
    description:
      'Mark a comment thread as resolved. Only after the requested change was applied (reply first), or when the user explicitly asked to resolve.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'id of the comment thread to resolve' },
        reopen: { type: 'boolean', description: 'true = reopen a resolved thread' },
      },
      required: ['id'],
    },
  },
  {
    name: 'edit_comment',
    description:
      "Rewrite a comment or reply; its author, anchor and replies stay. Others' comments only when the user asks.",
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        text: { type: 'string' },
      },
      required: ['id', 'text'],
    },
  },
  {
    name: 'insert_footnote',
    description:
      'Add a footnote: a superscript reference mark goes into the block (right after afterText, else at its end) and the note text prints at the bottom of that page. Use for sources, asides and clarifications the user asks to footnote.',
    inputSchema: {
      type: 'object',
      properties: {
        blockIndex: {
          type: 'integer',
          minimum: 0,
          description: 'block that gets the reference mark (0-based index)',
        },
        afterText: {
          type: 'string',
          description: 'exact text in that block the mark follows; omitted = end of the block',
        },
        text: { type: 'string', description: 'the note text (\\n separates paragraphs)' },
      },
      required: ['blockIndex', 'text'],
    },
  },
  {
    name: 'insert_endnote',
    description:
      'Add an endnote (same as insert_footnote, but the text collects at the end of the document). Use when the document already uses endnotes or the user asks for them.',
    inputSchema: {
      type: 'object',
      properties: {
        blockIndex: {
          type: 'integer',
          minimum: 0,
          description: 'block that gets the reference mark (0-based index)',
        },
        afterText: {
          type: 'string',
          description: 'exact text in that block the mark follows; omitted = end of the block',
        },
        text: { type: 'string', description: 'the note text (\\n separates paragraphs)' },
      },
      required: ['blockIndex', 'text'],
    },
  },
  {
    name: 'delete_note',
    description:
      'Remove a footnote or endnote together with its reference mark; ids from read_notes.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['footnote', 'endnote'] },
        id: { type: 'string', description: 'note id from read_notes' },
      },
      required: ['kind', 'id'],
    },
  },
  {
    name: 'edit_note',
    description:
      'Change the text of an existing footnote or endnote in place (findReplace inside the note): the note keeps its id, reference mark and formatting. Use for a typo or a citation fix instead of delete_note + insert_footnote.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: ['footnote', 'endnote'],
          description: 'omit when the id is unambiguous across footnotes and endnotes',
        },
        id: { type: 'string', description: 'note id from read_notes' },
        find: { type: 'string', description: 'exact text inside the note to replace' },
        replace: { type: 'string', description: 'replacement text ("" deletes the match)' },
        matchCase: { type: 'boolean', description: 'defaults to true' },
      },
      required: ['id', 'find', 'replace'],
    },
  },
  {
    name: 'read_notes',
    description:
      'List every footnote and endnote with its id, number, the block holding its reference mark and its text.',
    inputSchema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'add_comment',
    description:
      'Start a new comment thread on a block or on an exact text span inside it, without changing the document: review notes, questions, suggestions the user should decide on.',
    inputSchema: {
      type: 'object',
      properties: {
        blockIndex: {
          type: 'integer',
          minimum: 0,
          description: 'block to annotate (0-based index)',
        },
        text: {
          type: 'string',
          description:
            'exact text inside the block to anchor the comment to; omitted = the whole block',
        },
        occurrence: {
          type: 'integer',
          minimum: 1,
          description: 'which match to anchor when text occurs more than once (1-based, default 1)',
        },
        comment: { type: 'string', description: 'comment body; \\n starts a new paragraph' },
        author: { type: 'string', description: 'author name; default: the AI author' },
        initials: { type: 'string', description: 'author initials shown in the margin' },
      },
      required: ['blockIndex', 'comment'],
    },
  },
  {
    name: 'delete_comment',
    description:
      'Delete a comment. A thread root with replies is refused unless withReplies is true; a reply id deletes just that reply.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'id of the comment to delete' },
        withReplies: {
          type: 'boolean',
          description: 'also delete the replies of a thread root (default false)',
        },
      },
      required: ['id'],
    },
  },
  {
    name: 'insert_image',
    description:
      'Download a direct image link and insert it into the document (at the cursor / end of document).',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'direct image link' },
        maxWidthPx: { type: 'integer', minimum: 1, description: 'maximum width (px), default 480' },
      },
      required: ['url'],
    },
  },
  {
    name: 'insert_chart',
    description:
      'Insert a chart (saved as a native Word chart). Data must be real: from the document content, the conversation or attachments — do not make up numbers.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['bar', 'line', 'pie'], description: 'chart type' },
        title: { type: 'string', description: 'chart title' },
        categories: {
          type: 'array',
          items: { type: 'string' },
          description: 'category (x axis / sector) labels',
        },
        series: {
          type: 'array',
          description:
            'data series; values has the same length as categories, use null for missing data. Pie charts use only the first series',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              values: { type: 'array', items: { type: ['number', 'null'] } },
            },
            required: ['values'],
          },
        },
        colors: {
          type: ['array', 'object'],
          description:
            '["#RRGGBB", …] for the series in order (a pie: its slices), or {"<index>": "#RRGGBB"}; default the theme',
        },
        width: {
          type: ['number', 'string'],
          description: `${LENGTH_DESC}; default 6in, or by the height`,
        },
        height: {
          type: ['number', 'string'],
          description: `${LENGTH_DESC}; default 3.5in, or by the width`,
        },
        afterBlockIndex: {
          type: 'integer',
          minimum: -1,
          description:
            'insert after this block index; -1 = start of document; omitted = after the block containing the cursor',
        },
      },
      required: ['kind', 'categories', 'series'],
    },
  },
  {
    name: 'insert_smart_art',
    description:
      'Insert a SmartArt diagram, a mind map or a flowchart from an outline. Each item is a node, level 0 the top; it is saved as Word SmartArt. ' +
      'The diagram is laid out by its layout; the block list shows its node ids for edit_smart_art.',
    inputSchema: {
      type: 'object',
      properties: {
        layout: { type: 'string', enum: [...DIAGRAM_LAYOUTS], description: 'diagram layout' },
        items: {
          type: 'array',
          description: 'the nodes in outline order; empty = the layout’s sample',
          items: {
            type: 'object',
            properties: {
              text: { type: 'string' },
              level: { type: 'integer', minimum: 0, description: 'outline level, default 0' },
            },
            required: ['text'],
          },
        },
        outline: { type: 'string', description: `instead of items: ${OUTLINE_SYNTAX}` },
        afterBlockIndex: {
          type: 'integer',
          minimum: -1,
          description:
            'insert after this block index; -1 = start of document; omitted = after the block containing the cursor',
        },
      },
      required: ['layout'],
    },
  },
  {
    name: 'edit_smart_art',
    description:
      'Edit a SmartArt diagram by its nodes, whose ids the block list shows. Ops, applied in order: ' +
      '{op:"add", after?, text?, child?}, {op:"remove"|"promote"|"demote"|"moveUp"|"moveDown", id}, {op:"move", id, to} (with all below it, last under to), {op:"collapse"|"expand", id} (a mind map’s or flowchart’s branch), ' +
      '{op:"setText", id, text}, {op:"setLayout", layout}, {op:"setPicture", id, picture} (a PNG, JPEG or GIF data:image URL, or null to remove), {op:"setKind", id, kind: "step"|"start"|"decision"|"end"}, {op:"setLabel", id, text} (on the link into the node), {op:"link", id, to, text?}, {op:"unlink", id, to}, {op:"setOutline", text}. A diagram read from Word is saved anew, drawn by our layout.',
    inputSchema: {
      type: 'object',
      properties: {
        blockIndex: { type: 'integer', minimum: 0, description: 'block index of the diagram' },
        ops: {
          type: 'array',
          items: { type: 'object', properties: { op: { type: 'string' } }, required: ['op'] },
        },
      },
      required: ['blockIndex', 'ops'],
    },
  },
  {
    name: 'edit_chart',
    description:
      'Edit the data of an existing chart in the document (title/category labels/series names/values). Chart blocks in the block list can be edited; ' +
      'the category count and the number of values per series must match the original chart (data points cannot be added or removed).',
    inputSchema: {
      type: 'object',
      properties: {
        blockIndex: {
          type: 'integer',
          minimum: 0,
          description: 'block index of the chart (0-based)',
        },
        title: { type: 'string', description: 'new title (omit to keep)' },
        categories: {
          type: 'array',
          items: { type: ['string', 'null'] },
          description:
            'new category labels, same length as the original; pass null for positions to keep',
        },
        series: {
          type: 'array',
          description: 'series to change',
          items: {
            type: 'object',
            properties: {
              index: { type: 'integer', minimum: 0, description: 'series index (0-based)' },
              name: { type: 'string', description: 'new series name (omit to keep)' },
              values: {
                type: 'array',
                items: { type: ['number', 'null'] },
                description:
                  'new values, same length as the original series; pass null for positions to keep',
              },
            },
            required: ['index'],
          },
        },
      },
      required: ['blockIndex'],
    },
  },
  {
    name: 'set_header_footer',
    description:
      'Set the header or footer text. \\n between lines; {PAGE} {NUMPAGES} {DATE} {TIME} become fields; "" clears. ' +
      'Lines keep alignment/styling unless align/font given; images stay. view first/even writes that variant, switching it on (off:true: off). ' +
      'image (http(s) or data: URL) adds a picture line, at most 48pt high, placed by align.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['header', 'footer'] },
        text: { type: 'string' },
        view: { type: 'string', enum: ['default', 'first', 'even'] },
        section: { type: 'integer', minimum: 0, description: '0-based; header 0, footer last' },
        linkToPrevious: { type: 'boolean' },
        off: { type: 'boolean' },
        image: { type: 'string' },
        align: { type: 'string', enum: ['left', 'center', 'right'] },
        font: {
          type: 'object',
          description: 'bold, italic, underline, fontSize (pt), fontFamily, color "#RRGGBB"',
        },
      },
      required: ['kind'],
    },
  },
  PAGE_SETUP_TOOL,
  SECTION_BREAK_TOOL,
  INSERT_BREAK_TOOL,
  DEFINE_STYLE_TOOL,
  LIST_STYLES_TOOL,
  SET_WATERMARK_TOOL,
  SET_DESIGN_TOOL,
  INSERT_TEXT_BOX_TOOL,
  INSERT_PICTURE_TOOL,
  REPLACE_PICTURE_TOOL,
  CROP_PICTURE_TOOL,
]
