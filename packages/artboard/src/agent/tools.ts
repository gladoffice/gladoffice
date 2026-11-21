// SPDX-License-Identifier: Apache-2.0
import type { AgentToolCapability, AgentToolDef } from '@gladoffice/platform'
import { guideTool, opNamesArray, type GuideTopic } from '@gladoffice/platform/op-catalog'
import { designGuideTopics, designOpCatalogBody } from './design-ops'
import { STYLE_PROMPT_KINDS } from '../stylepicker/types'
import { WRITE_CONTENT_INPUT } from './content'
import { GENERATED_DESIGN_SCHEMA } from './generate'
import { TEMPLATE_SEARCH_INPUT } from './templates'
import { CRITIC_GUIDE, DESIGN_CHECK_INPUT } from './critic'
import { fontGuide } from './validate'
import { FEATURE_3D } from '@gladoffice/platform/features'

/**
 * The artboard agent's tools (docs/spec/agent-editors.md). `design_read`,
 * `design_check` and `design_apply` share their names and the `ops` schema with the
 * MCP tools; the others need the live editor. Pure data, so the CLI's parity test
 * can compare them without the editor.
 */

function tool(
  name: string,
  description: string,
  inputSchema: Record<string, unknown>,
): AgentToolDef {
  return { name, description, inputSchema }
}

interface ArtboardTools {
  common: AgentToolCapability[]
  /** with a picture library */
  pictures: AgentToolCapability[]
  /** the SVG assets (docs/spec/svg-editor.md, SVG assets): in every build */
  svgAssets: AgentToolCapability[]
  /** with the same picker data as the gallery Style filter */
  styles: AgentToolCapability[]
  slides: AgentToolCapability[]
  /** with a template library */
  templates: AgentToolCapability[]
  /** in a video document (docs/spec/video.md, 6) */
  video: AgentToolCapability[]
}

let cache: ArtboardTools | undefined
let topics: GuideTopic[] | undefined
/** the catalog the caches were made from: a registered op group (video-ops.ts) makes a new one */
let madeFrom: unknown
let topicsFrom: unknown

/**
 * The in-app `guide` topics: the op groups and the fonts (the design guide is in the prompt);
 * the ops that make 3D content only with `with3d` (docs/spec/scene3d.md, Feature switch).
 */
export function artboardGuideTopics(with3d = FEATURE_3D): GuideTopic[] {
  if (topicsFrom !== designOpCatalogBody(with3d)) topics = undefined
  topicsFrom = designOpCatalogBody(with3d)
  topics ??= [
    ...designGuideTopics(with3d),
    { name: 'fonts', summary: 'the self-hosted font families by script', text: fontGuide },
    { name: 'check', summary: 'design_check issues and fixes', text: () => CRITIC_GUIDE },
  ]
  return topics
}

/**
 * Tools for every design (`common`), for presentations (`slides`) and, with a template
 * library, the template tools (docs/spec/ai.md, Content first and template tools); the ops
 * that make 3D content only with `with3d` (docs/spec/scene3d.md, Feature switch).
 */
export function artboardTools(with3d = FEATURE_3D): ArtboardTools {
  const catalog = designOpCatalogBody(with3d)
  if (cache && madeFrom === catalog) return cache
  madeFrom = catalog
  const opsSchema = {
    ...opNamesArray(catalog),
    description:
      'JSON array of design ops, every entry with "op" and the fields its guide topic lists',
  }
  const pageInput = {
    type: 'integer',
    description: '0-based page index (default: every page)',
  }
  const common: AgentToolCapability[] = [
    { tool: guideTool(artboardGuideTopics(with3d)), effect: 'read' },
    {
      tool: tool(
        'design_read',
        'Pages and elements of the open design: element ids, type, geometry in page px, text with font and color, fills, image sources and the {{field}} placeholders; for a presentation also each slide’s layout, notes and the layouts. page narrows to one page.',
        { type: 'object', properties: { page: pageInput } },
      ),
      effect: 'read',
    },
    {
      tool: tool(
        'design_check',
        'Validator errors and warnings, and layout and type issues of the open design, each with page px, ids and a fix (guide check).',
        DESIGN_CHECK_INPUT,
      ),
      effect: 'read',
    },
    {
      tool: tool(
        'design_apply',
        `Edit the open design with a batch of ops. Atomic; one undo step. Ops by guide topic: ${catalog.groups
          .map((g) => `${g.name} (${g.ops.join(', ')})`)
          .join('; ')}.`,
        { type: 'object', properties: { ops: opsSchema }, required: ['ops'] },
      ),
      effect: 'edit',
    },
    {
      tool: tool(
        'write_design',
        'Create a free-form design or restart when the user says the overall direction is wrong; never for local edits. Replaces every page with text, shape, image and line elements (fields: guide elements, addElement). Must pass the template validator or nothing changes. One undo step.',
        {
          type: 'object',
          properties: { document: GENERATED_DESIGN_SCHEMA },
          required: ['document'],
        },
      ),
      effect: 'edit',
    },
    {
      tool: tool(
        'restyle_design',
        'Use items for document-wide colours/fonts/lines/shapes, one requested item at a time (item to option id; design_read shows recorded items; unknown options return choices). Also accepts palette (whole: backgrounds and text too, kept readable; accents: accent colors only) and a self-hosted font family for all text. One undo step.',
        {
          type: 'object',
          properties: {
            items: {
              type: 'object',
              description:
                'design item (colour, fonts, lines, shapes, icons, charts, photos, motion) → option id',
              additionalProperties: { type: 'string' },
            },
            palette: { type: 'array', items: { type: 'string' }, description: '2-8 CSS colors' },
            mode: { enum: ['whole', 'accents'] },
            font: { type: 'string', description: 'a self-hosted font family' },
          },
        },
      ),
      effect: 'edit',
    },
  ]
  common.push({
    tool: tool(
      'measure_text',
      'Size of a text before placing it: {width, height, lines} in px. Wraps at width, else one line per paragraph. text with style fields, or id of a text element.',
      {
        type: 'object',
        properties: {
          text: { type: 'string' },
          id: { type: 'string' },
          width: { type: 'number' },
          fontFamily: { type: 'string' },
          fontSize: { type: 'number' },
          fontWeight: { type: 'number' },
          lineHeight: { type: 'number' },
          letterSpacing: { type: 'number', description: 'em' },
        },
      },
    ),
    effect: 'read',
  })
  const pictures: AgentToolCapability[] = [
    {
      tool: tool(
        'picture_search',
        'Find pictures in the GladOffice picture library (pictures are never generated): query words match subjects (business/finance, food/desserts-baking, …) and styles; id (an image element) ranks them for that frame. Each hit: name, subject, styles, aspect. Then picture_replace.',
        {
          type: 'object',
          properties: {
            query: { type: 'string' },
            id: { type: 'string', description: 'an image element' },
            limit: { type: 'integer', minimum: 1, maximum: 20, description: 'default 8' },
          },
        },
      ),
      effect: 'read',
    },
    {
      tool: tool(
        'picture_replace',
        'Put a library picture (a name from picture_search) into an image element, cropped to its frame. One undo step.',
        {
          type: 'object',
          properties: { id: { type: 'string' }, name: { type: 'string' } },
          required: ['id', 'name'],
        },
      ),
      effect: 'edit',
    },
  ]
  const svgAssets: AgentToolCapability[] = [
    {
      tool: tool(
        'svg_asset_search',
        'Find GladOffice SVG assets (icons, illustrations, animated characters, loaders, badges, patterns, maps, a chart kit): every query word matches names or tags. Each hit: id, name, tags, style (a library asset), animated (it moves: plays in shows, videos and websites, still in other exports), aspect. Then svg_asset_insert. For people, use the four new sets first (humaaans, open-peeps, kenney-toon, kenney-shape). Old people sets are a fallback: use one only when no new set has a fitting character, profession or style AND the old one matches both. Users still see and can use the old people in the library. Hits of the new sets come first.',
        {
          type: 'object',
          properties: {
            query: { type: 'string' },
            limit: { type: 'integer', minimum: 1, maximum: 20, description: 'default 8' },
          },
          required: ['query'],
        },
      ),
      effect: 'read',
    },
    {
      tool: tool(
        'svg_asset_insert',
        'Insert an SVG asset (an id from svg_asset_search) as an SVG picture: into the image element id (cropped to its frame), else as a new picture centred on the current page, width px wide (default 40 % of the page). One undo step.',
        {
          type: 'object',
          properties: {
            asset: { type: 'string' },
            id: { type: 'string', description: 'an image element to put it in' },
            width: { type: 'number', description: 'px, a new picture only' },
          },
          required: ['asset'],
        },
      ),
      effect: 'edit',
    },
  ]
  const slides: AgentToolCapability[] = [
    {
      tool: tool(
        'add_slide',
        'Add a slide made from a layout (its empty placeholders) after a slide. One undo step.',
        {
          type: 'object',
          properties: {
            layout: { type: 'string', description: 'layout id or name (see design_read layouts)' },
            after: { type: 'integer', description: '0-based slide index (default: the last)' },
          },
        },
      ),
      effect: 'edit',
    },
    {
      tool: tool(
        'set_slide_notes',
        'Replace the speaker notes of a slide ("" removes them). One undo step.',
        {
          type: 'object',
          properties: { page: { type: 'integer' }, text: { type: 'string' } },
          required: ['page', 'text'],
        },
      ),
      effect: 'edit',
    },
  ]
  const templates: AgentToolCapability[] = [
    {
      tool: tool(
        'template_search',
        'Search the GladOffice template catalogue (any language): ids with name, category, size, page count, description and tags, the first hits with their page roles, and the recommended hit. category or kind (deck, design, site, app, video) narrows it; the video categories belong to kind video alone.',
        TEMPLATE_SEARCH_INPUT,
      ),
      effect: 'read',
    },
    {
      tool: tool(
        'apply_template',
        'Apply a template from template_search. A document with content keeps it when the template is of its kind (deck, design, site or app): every page takes the template’s design and style, its text in the template slots of its role (no slot: to the notes in a deck, else to a new page). sampleContent: true, an empty document or a video takes the template whole with its sample text. One undo step.',
        {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'a template id from template_search' },
            sampleContent: {
              type: 'boolean',
              description: "take the template's pages with their sample content",
            },
          },
          required: ['id'],
        },
      ),
      effect: 'edit',
    },
    {
      tool: tool(
        'write_content',
        'Write new content or restart when the user says the overall direction is wrong; never for local edits. Outline only the requested sections/modules, then write one entry per page with its role and real text (title, body, bullets, cta, stats, items, people), never layout or filler. Uses template (a same-kind id from template_search), else the open design, else a template picked for topic. Replaces every page; one undo step.',
        WRITE_CONTENT_INPUT,
      ),
      effect: 'edit',
    },
  ]
  const styles: AgentToolCapability[] = [
    {
      tool: tool(
        'style_prompt',
        'Read a visual style reference in the interface language before designing in that style. style is a style id (for example woodcut or bauhaus); kind optionally tailors the composition advice. Returns Markdown, without changing the document.',
        {
          type: 'object',
          properties: {
            style: { type: 'string', description: 'the style id' },
            kind: { type: 'string', enum: [...STYLE_PROMPT_KINDS] },
          },
          required: ['style'],
          additionalProperties: false,
        },
      ),
      effect: 'read',
    },
  ]
  const video: AgentToolCapability[] = [
    {
      tool: tool(
        'export_video',
        'Only when the user asks to export the video: opens the Export dialog set to this format (whole video); the user presses Export and picks where to save. Changes nothing in the document.',
        {
          type: 'object',
          properties: {
            format: { enum: ['mp4', 'webm', 'gif', 'hyperframes'], description: 'default mp4' },
            resolution: {
              enum: ['360', '480', '720', '1080', 'page'],
              description: 'video: 720, 1080 or page (its own size); GIF: 360, 480 or 720',
            },
            fps: { enum: [10, 15, 30, 60], description: 'video 30 or 60; GIF 10 or 15' },
            sound: { type: 'boolean', description: 'video only (default: on when it has sound)' },
          },
          additionalProperties: false,
        },
      ),
      effect: 'edit',
    },
  ]
  cache = { common, pictures, svgAssets, slides, templates, styles, video }
  return cache
}
