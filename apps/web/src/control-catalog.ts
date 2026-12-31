// SPDX-License-Identifier: Apache-2.0
/**
 * The workspace control's tool catalog and input validation (docs/spec/agent-rpc.md,
 * Workspace control), split out of control.ts.
 */
import { LIBRARY_SORTS } from '@gladoffice/music-library'
import type { AgentErrorCode, DestructiveNotice } from '@gladoffice/platform'
import { FEATURE_3D, FEATURE_SVG, FEATURE_VIDEO } from '@gladoffice/platform/features'
import type { ControlTabInfo, ControlTool } from './control'

/** A refusal whose message reaches the model. Other throws become a generic message. */
export class ControlError extends Error {
  constructor(
    readonly code: AgentErrorCode,
    message: string,
  ) {
    super(message)
  }
}

/** The largest file a call takes or returns. */
export const MAX_FILE_BYTES = 64 * 1024 * 1024
/** Home's create cards (docs/spec/shell.md, Create). */
const NEW_KINDS = [
  'docs',
  'sheets',
  'slides',
  'pdf',
  'design',
  'web',
  'code',
  'music',
  'svg',
  'video',
  'image',
  'audio',
  'subtitles',
  'scene3d',
] as const
export type NewKind = (typeof NEW_KINDS)[number]
/** the kinds only a feature switch brings (architecture.md, Feature switches) */
const SWITCHED: Partial<Record<NewKind, 'svg' | 'video' | '3d'>> = {
  svg: 'svg',
  video: 'video',
  scene3d: '3d',
}
/** what document_new makes in this build: Home's cards, without those whose switch is off */
export const newKinds = (
  on: Record<'svg' | 'video' | '3d', boolean> = {
    svg: FEATURE_SVG,
    video: FEATURE_VIDEO,
    '3d': FEATURE_3D,
  },
): NewKind[] =>
  NEW_KINDS.filter((kind) => {
    const feature = SWITCHED[kind]
    return !feature || on[feature]
  })

// ---- the catalog ----

export type Schema = {
  type: 'object' | 'string' | 'integer' | 'number' | 'boolean' | 'array'
  items?: Schema
  maxItems?: number
  description?: string
  properties?: Record<string, Schema>
  required?: string[]
  additionalProperties?: boolean
  enum?: readonly string[]
  minLength?: number
  maxLength?: number
  minimum?: number
  maximum?: number
}
interface ToolSpec {
  name: string
  effect: 'read' | 'edit'
  description: string
  properties: Record<string, Schema>
  required?: string[]
  /** The whole tool, or these properties, only for a bridge caller. */
  bridgeOnly?: true | string[]
  /** Offered to the Home conversation, which has no tab (agent-rpc.md, The Home conversation). */
  home?: true
  /** What this input would destroy in `target` (the tab it names), or null. */
  destructive?(input: Record<string, unknown>, target: ControlTabInfo): DestructiveNotice | null
}
const id = (description: string): Schema => ({
  type: 'string',
  minLength: 1,
  maxLength: 256,
  description,
})
const tabId = id(
  "A tab id from tabs_list. Without it: in the app's AI panel, the tab of this conversation; for an outside agent, the tab active when the call runs (give tabId to be sure).",
)
const bridgeTabId = id('A tab id from tabs_list.')
const deliver: Schema = {
  type: 'string',
  enum: ['picker', 'bytes'],
  description:
    '"picker" (default) saves through the app: the open file, a picker or a download. "bytes" returns the file as base64 for the caller to write; the tab stays unsaved until document_mark_saved.',
}
/** The bridge-only real path a tab keeps to answer `open_check` (docs/spec/agent-connector.md). */
const realPath: Schema = {
  type: 'string',
  minLength: 1,
  maxLength: 4096,
  description:
    "The file's real path on disk, kept only to tell the connector the file is open here.",
}
/** A file name, never a path. */
const fileName = (description: string): Schema => ({
  type: 'string',
  minLength: 1,
  maxLength: 255,
  description,
})
const page = (description: string): Schema => ({ type: 'integer', minimum: 1, description })
const MAX_LIMIT = 100
const limit: Schema = {
  type: 'integer',
  minimum: 1,
  maximum: MAX_LIMIT,
  description: 'At most this many results (default 20).',
}

/** a list of words, optionally from a fixed set */
const words = (description: string, values?: readonly string[]): Schema => ({
  type: 'array',
  maxItems: 50,
  description,
  items: values
    ? { type: 'string', enum: values }
    : { type: 'string', minLength: 1, maxLength: 64 },
})

export const TOOLS: ToolSpec[] = [
  {
    name: 'tabs_list',
    effect: 'read',
    home: true,
    description:
      'List the open tabs: id, kind (docs, sheets, slides, pdf, design, code), title, unsaved changes, whether the editor has started and has AI tools, its Save As formats, and, while it plays sound or is paused part-way, playback: { playing, paused, position?, length? (seconds), seekable, controls } (controls false: a sound tab_playback cannot control).',
    properties: {},
  },
  {
    name: 'tab_playback',
    effect: 'edit',
    description:
      "Control what a tab plays, as the tab's speaker does: play, pause, stop, or seek to a position in seconds. Only a tab whose tabs_list playback has controls: true; seek only when seekable. The new state shows in tabs_list a moment later.",
    properties: {
      tabId,
      action: { type: 'string', enum: ['play', 'pause', 'stop', 'seek'] },
      position: {
        type: 'number',
        minimum: 0,
        description: 'For seek: seconds from the start, at most the length.',
      },
    },
    required: ['action'],
  },
  {
    name: 'tab_activate',
    effect: 'edit',
    home: true,
    description: 'Show a tab to the user.',
    properties: { tabId: bridgeTabId },
    required: ['tabId'],
    bridgeOnly: true,
  },
  {
    name: 'tab_close',
    effect: 'edit',
    description:
      'Close a tab. A tab with unsaved changes is refused unless discard is true, which throws its changes away; save it first when the user wants to keep them.',
    properties: {
      tabId: bridgeTabId,
      discard: { type: 'boolean', description: 'Close even with unsaved changes, losing them.' },
    },
    required: ['tabId'],
    destructive: (input, target) =>
      target.dirty && input.discard === true ? { kind: 'close-discard', name: target.title } : null,
  },
  {
    name: 'recent_list',
    effect: 'read',
    home: true,
    description: 'List recent files (newest first), optionally filtered by a name fragment.',
    properties: {
      query: { type: 'string', maxLength: 256, description: 'Part of the file name.' },
      limit,
    },
  },
  {
    name: 'templates_search',
    effect: 'read',
    home: true,
    description:
      "Find design templates (presentations, posters, social posts, websites, apps, resumes, menus…) as Home's template search does: words of their names, descriptions, tags and categories, in any language. Without a query, the first templates of the catalog.",
    properties: {
      query: { type: 'string', maxLength: 256, description: 'Words to look for.' },
      limit,
    },
  },
  {
    name: 'music_library_search',
    effect: 'read',
    home: true,
    description:
      'Find ready-made instrumental music in the music library (about 1,400 pieces for videos, slides, podcasts, games, study, events…), as its search does: words of the names, descriptions, styles, countries and cultures ("Chinese", "Irish", "Brazilian"), moods, uses, tags (game scenes such as boss fight or dungeon, occasions such as wedding or Christmas, topics, feelings) and instruments, in English or the UI language. Filters are lists, a piece matching any value of each. Without a query or filters, the first pieces. Open one with music_library_open.',
    properties: {
      query: { type: 'string', maxLength: 256, description: 'Words to look for.' },
      style: words(
        'Style ids (classical:baroque-classical, lofi, celtic, k-pop…), groups (classical, background, other, game, world) or regions (east-asia, europe, latin-america, africa…).',
      ),
      collection: words(
        'Collections: classical (Classical masterpieces: classical works restored from public-domain scores, with their composer).',
        ['classical'],
      ),
      author: words(
        'Composer ids (bach, chopin…; composers with fewer than 20 pieces are other-classical), models from piece authors (Claude Opus 5.6, Claude Fable 5.2…; a model finds its pieces at every effort), human for every classical composer, ai for every model.',
      ),
      mood: words('Moods: warm, calm, playful, nostalgic, epic, tense…'),
      use: words(
        'Uses: background, video, slides, study, intro, outro, event, vlog, trailer, game, podcast, kids, ad, meditation, social-media, product-demo, animation.',
      ),
      tag: words(
        'Tags: game scenes (game-menu, game-overworld, game-town, game-dungeon, game-battle, game-boss, game-stealth, game-puzzle, game-life-sim, game-romance, game-festival, game-victory, game-over, game-cutscene, game-stinger), game genres and looks (rpg, platformer, pixel, arcade, racing, farming, visual-novel, fantasy, sci-fi, horror, cute), occasions (christmas, halloween, new-year, lunar-new-year, wedding, birthday, party…), topics (technology, business, sports, travel, nature, night, space…) and feelings (romantic, sad, funny, inspiring).',
      ),
      instrument: words(
        'Instruments: epiano, pluck, pad, bass, organ, bell, squareLead, stringPad, drums.',
      ),
      place: words('Countries and cultures: china, japan, korea, ireland, brazil, mexico, india…'),
      tempo: words('slow (under 80 BPM), medium (80–119), fast (120 and up).', [
        'slow',
        'medium',
        'fast',
      ]),
      length: words('short (under 30 s), medium (30–60 s), long (1–3 min), extended.', [
        'short',
        'medium',
        'long',
        'extended',
      ]),
      loop: { type: 'boolean', description: 'Only pieces that loop seamlessly.' },
      sort: {
        type: 'string',
        enum: [...LIBRARY_SORTS],
        description:
          'default: category order or search relevance; popularity: high to low; name/author: localized A–Z; length/tempo: low to high. Ties keep category order.',
      },
      limit,
    },
  },
  {
    name: 'music_library_open',
    effect: 'edit',
    home: true,
    description:
      'Open a copy of a music library piece in a new music tab and wait until its editor has started; then tab_inspect and tab_execute (music_read, music_apply) edit it.',
    properties: {
      id: id('A piece id from music_library_search.'),
      lang: {
        type: 'string',
        maxLength: 15,
        description:
          "A language tag such as de or zh-TW: the piece's lyric version in that language becomes the default (default: the interface language).",
      },
      activate: { type: 'boolean', description: 'Show the new tab (default true).' },
    },
    required: ['id'],
    bridgeOnly: ['activate'],
  },
  {
    name: 'document_new',
    effect: 'edit',
    home: true,
    description: `Create a new document in a new tab, as the Home page does, and wait until its editor has started. kind: docs (Word document), sheets (spreadsheet), slides (presentation), pdf (blank PDF), design (graphic design), web (website or app design), code (Markdown, text or HTML), music (a song score)${FEATURE_SVG ? ', svg (the SVG Vector editor: an SVG drawing or animation)' : ''}${FEATURE_VIDEO ? ', video (a video with a timeline and sound)' : ''}, image (a picture), audio (a sound recording)${FEATURE_3D ? ', scene3d (a 3D scene)' : ''}. Then use tab_inspect and tab_execute with the returned tabId to fill it.`,
    properties: {
      kind: { type: 'string', enum: newKinds(), description: 'What to create.' },
      template: id('A template id from templates_search; starts a design from that template.'),
      width: { type: 'integer', minimum: 50, maximum: 8000, description: 'Design width in px.' },
      height: { type: 'integer', minimum: 50, maximum: 8000, description: 'Design height in px.' },
      name: fileName(
        'The file name with its extension, such as test_inventory.py or Q3 report.docx (no folders): the tab and the first Save take it; for code its extension picks the language.',
      ),
      activate: { type: 'boolean', description: 'Show the new tab (default true).' },
    },
    required: ['kind'],
    bridgeOnly: ['activate'],
  },
  {
    name: 'file_open',
    effect: 'edit',
    home: true,
    description:
      'Open a file in a tab and wait until its editor has started: a recent file (recentId from recent_list; one already open answers its tab) or, for an outside tool, bytes it read (name and bytesBase64; always a new tab).',
    properties: {
      recentId: id('A file id from recent_list.'),
      name: fileName('The file name with its extension, such as Report.docx (no folders).'),
      bytesBase64: {
        type: 'string',
        maxLength: Math.ceil(MAX_FILE_BYTES / 3) * 4,
        description: 'The file content in base64 (at most 64 MiB of file).',
      },
      activate: { type: 'boolean', description: 'Show the tab (default true).' },
      editor: id(
        "Open with: another editor of the file's Open with choices, such as docs for a .md file or audio for a video (default: the editor the file opens in).",
      ),
      path: realPath,
    },
    bridgeOnly: ['name', 'bytesBase64', 'activate', 'path'],
  },
  {
    name: 'document_version_history',
    effect: 'edit',
    description:
      "List this document's saved versions, newest first. Give a listed versionId to restore it as unsaved. Restoring this conversation's tab reopens it and ends the conversation.",
    properties: { tabId, versionId: id('A restorable version id from the document version list.') },
    destructive: (input, target) =>
      input.versionId === undefined ? null : { kind: 'replace-document', name: target.title },
  },
  {
    name: 'document_save',
    effect: 'edit',
    description:
      'Save the tab as the Save button does: back to its file, or (a new document) where the user picks. The user may have to confirm in a prompt; saved is false when they closed it.',
    properties: { tabId, deliver },
    bridgeOnly: ['deliver'],
    // writing back over the file it was opened from or saved to
    destructive: (input, target) =>
      target.named && input.deliver !== 'bytes'
        ? { kind: 'overwrite-file', name: target.title }
        : null,
  },
  {
    name: 'document_save_as',
    effect: 'edit',
    description:
      "Save the tab to a new place the user picks, optionally in another of the tab's Save As formats (tabs_list saveFormats). Saving in another format writes a copy and the tab keeps its own file; only a tab with no file of its own yet (named false) is reopened on the saved file.",
    properties: {
      tabId,
      format: id('A Save As format id of the tab, such as docx, odt, md or pdf.'),
      deliver,
    },
    bridgeOnly: ['deliver'],
  },
  {
    name: 'document_export',
    effect: 'edit',
    description:
      'Export or convert the tab without changing it. Without format, lists the formats. With format, writes the file where the user picks (or downloads it); exported is false when they closed the prompt.',
    properties: {
      tabId,
      format: id('An export format id from the list.'),
      options: {
        type: 'object',
        description:
          "The export dialog's choices, for a format listed via export: the format takes those it has, the rest stay its defaults.",
        properties: {
          bitrate: { type: 'integer', description: 'Sound: MP3 or Ogg Opus kbit/s.' },
          quality: {
            type: 'integer',
            minimum: 1,
            maximum: 100,
            description: 'Page images: JPEG quality.',
          },
          scale: { type: 'number', minimum: 1, maximum: 3, description: 'Page images: 1, 2 or 3.' },
          resolution: { type: 'integer', description: 'Video: the height in px, 720 or 1080.' },
          fps: { type: 'integer', description: 'Video: 30 or 60; GIF: 10 or 15.' },
          videoQuality: { type: 'string', enum: ['medium', 'high', 'very-high'] },
          width: { type: 'integer', description: 'GIF: the width in px, 360, 480 or 720.' },
          toc: { type: 'boolean', description: 'EPUB: a table of contents from the headings.' },
          bookmarks: { type: 'boolean', description: 'PDF: bookmarks from the headings.' },
          pages: {
            type: 'string',
            description:
              'Design, deck: only these pages, such as 1-3, 5; a hidden slide only by its own number.',
          },
          transparent: { type: 'boolean', description: 'Design, deck PNG: no page background.' },
          marks: { type: 'boolean', description: 'Design PDF: bleed, crop and fold marks.' },
          perPage: { type: 'number', description: 'Design video, GIF: seconds a page, 1-60.' },
          text: {
            type: 'string',
            enum: ['embed', 'outline', 'names'],
            description: 'SVG drawing, optimized: embed fonts, text as outlines, or font names.',
          },
        },
      },
      deliver,
    },
    bridgeOnly: ['deliver'],
  },
  {
    name: 'document_mark_saved',
    effect: 'edit',
    description:
      'After writing a file from deliver "bytes" in the tab\'s own format: mark the tab saved under that name. dirty is true when the tab changed after the bytes were taken.',
    properties: {
      tabId: bridgeTabId,
      name: fileName('The written file name with its extension (no folders).'),
      revision: id('The revision that came with the bytes.'),
      path: realPath,
    },
    required: ['tabId', 'name', 'revision'],
    bridgeOnly: true,
  },
  {
    name: 'undo',
    effect: 'edit',
    description:
      "Undo the latest change in the tab with the editor's own Undo, whoever made it. changed is false when there was nothing to undo.",
    properties: { tabId },
  },
  {
    name: 'redo',
    effect: 'edit',
    description: "Redo the latest undone change with the editor's own Redo.",
    properties: { tabId },
  },
  {
    name: 'navigate',
    effect: 'read',
    description:
      'Move the editor to one place: page (PDF, design), slide (presentation), line (Code & Text), cell (a sheet cell or range such as B2 or Data!B2:D9) or block (a Docs block index from the document context). Give exactly one.',
    properties: {
      tabId,
      page: page('One-based page number.'),
      slide: page('One-based slide number.'),
      line: page('One-based line number.'),
      cell: { type: 'string', minLength: 1, maxLength: 256, description: 'A cell or range.' },
      block: { type: 'integer', minimum: 0, description: 'A block index.' },
    },
  },
  {
    name: 'tab_inspect',
    effect: 'read',
    home: true,
    description:
      "Read another tab's AI context: its tool catalog (names, descriptions, input schemas), document text and selection.",
    properties: {
      tabId: bridgeTabId,
      selectionId: id('A selection id from an earlier tab_inspect of this tab.'),
    },
    required: ['tabId'],
  },
  {
    name: 'tab_execute',
    effect: 'edit',
    home: true,
    description:
      "Run one tool of another tab's catalog (from tab_inspect) with its input. The changes form one AI run in that tab, undone together by tab_undo_run.",
    properties: {
      tabId: bridgeTabId,
      tool: id("The tool's name in that tab's catalog."),
      input: { type: 'object', description: "The tool's input, as its schema describes." },
      selectionId: id('Run on a selection captured by tab_inspect (first call of a run only).'),
      pictures: {
        type: 'string',
        enum: ['compact', 'full'],
        description:
          "Pictures in the result: compact (default; JPEG, long side up to 1280 px) or full (the editor's own).",
      },
    },
    bridgeOnly: ['pictures'],
    required: ['tabId', 'tool', 'input'],
  },
  {
    name: 'tab_end_run',
    effect: 'edit',
    home: true,
    description: 'End the AI run in a tab; the next tab_execute there starts a new one.',
    properties: { tabId: bridgeTabId },
    required: ['tabId'],
  },
  {
    name: 'tab_undo_run',
    effect: 'edit',
    home: true,
    description:
      "Undo the last AI run made in a tab through tab_execute, if it is still that editor's latest change.",
    properties: { tabId: bridgeTabId },
    required: ['tabId'],
  },
  {
    name: 'find_control',
    effect: 'read',
    home: true,
    description:
      "Find where a control (a button, menu row, ribbon command, panel or shortcut) is in the app, as the editor's Search commands box does. When the user asks where something is or how to do something, call find_control, then show_control to point at it, and explain the steps by the names shown. Returns the best matches of the tab's editor (id, name in the interface language and in English, path from the outermost menu or tab, shortcut, place, disabled and why) and of the app's own controls (shell, ids starting with shell: — the top bar's AI, Settings, language, theme, New tab and Download, and Home's create cards). Without a tab (Home), only the app's own. Query in English or the interface language, by the control's name or what it does.",
    properties: {
      query: {
        type: 'string',
        minLength: 1,
        maxLength: 256,
        description: 'What to look for: a command name or what it does ("bold", "page margins").',
      },
      tabId,
      limit: {
        type: 'integer',
        minimum: 1,
        maximum: 50,
        description: 'At most this many matches of the editor (default 10).',
      },
    },
    required: ['query'],
  },
  {
    name: 'show_control',
    effect: 'read',
    home: true,
    description:
      'Point at a control found by find_control: open what holds it (a ribbon tab, a menu, a panel) and spotlight it for the user, as the Search commands box shows it. It never runs the command. shown is false with a note when there is nothing to open: a shortcut-only command ("Shortcut: …"), one in the right-click menu, or one not available right now. Then tell the user the steps by the names shown.',
    properties: {
      id: {
        type: 'string',
        minLength: 1,
        maxLength: 300,
        description: "A control id from find_control (shell: ids are the app's own).",
      },
      tabId,
    },
    required: ['id'],
  },
]

export function definition(spec: ToolSpec, bridge: boolean): ControlTool {
  const hidden = bridge || spec.bridgeOnly === true ? [] : (spec.bridgeOnly ?? [])
  const properties = Object.fromEntries(
    Object.entries(spec.properties).filter(([name]) => !hidden.includes(name)),
  )
  return {
    name: spec.name,
    effect: spec.effect,
    // tab_execute asks the tab's editor (AgentSurface.assess)
    ...(spec.destructive || spec.name === 'tab_execute' ? { destructive: true as const } : {}),
    description: spec.description,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties,
      ...(spec.required ? { required: spec.required } : {}),
    },
  }
}

// ---- input validation ----

export const plainObject = (value: unknown): value is Record<string, unknown> =>
  !!value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value))

/** The first problem with `value`, or undefined. */
export function problem(schema: Schema, value: unknown, path: string): string | undefined {
  if (schema.type === 'object') {
    if (!plainObject(value)) return `${path} must be an object.`
    if (!schema.properties) return undefined
    for (const name of schema.required ?? [])
      if (value[name] === undefined) return `${path}.${name} is required.`
    for (const [name, child] of Object.entries(value)) {
      const property = schema.properties[name]
      if (!property) return `${path}.${name} is not an input of this tool.`
      const found = problem(property, child, `${path}.${name}`)
      if (found) return found
    }
    return undefined
  }
  if (schema.type === 'array') {
    if (!Array.isArray(value)) return `${path} must be a list.`
    if (schema.maxItems !== undefined && value.length > schema.maxItems)
      return `${path} has too many items.`
    for (const [index, item] of value.entries()) {
      const found = schema.items && problem(schema.items, item, `${path}[${index}]`)
      if (found) return found
    }
    return undefined
  }
  if (schema.type === 'boolean')
    return typeof value === 'boolean' ? undefined : `${path} must be true or false.`
  if (schema.type === 'integer' || schema.type === 'number') {
    if (schema.type === 'integer' ? !Number.isSafeInteger(value) : !Number.isFinite(value))
      return schema.type === 'integer'
        ? `${path} must be a whole number.`
        : `${path} must be a number.`
    const number = value as number
    if (schema.minimum !== undefined && number < schema.minimum)
      return `${path} must be at least ${schema.minimum}.`
    if (schema.maximum !== undefined && number > schema.maximum)
      return `${path} must be at most ${schema.maximum}.`
    return undefined
  }
  if (typeof value !== 'string') return `${path} must be a string.`
  if (schema.enum && !schema.enum.includes(value))
    return `${path} must be one of ${schema.enum.join(', ')}.`
  if (schema.minLength !== undefined && value.length < schema.minLength)
    return `${path} must not be empty.`
  if (schema.maxLength !== undefined && value.length > schema.maxLength)
    return `${path} is too long.`
  return undefined
}
