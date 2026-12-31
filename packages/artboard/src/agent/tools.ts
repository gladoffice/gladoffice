// SPDX-License-Identifier: Apache-2.0
import type { AgentToolCapability, AgentToolDef } from '@gladoffice/platform'
import { guideTool, type GuideTopic } from '@gladoffice/platform/op-catalog'
import { designGuideTopics, designOpCatalogBody } from './design-ops'
import { STYLE_PROMPT_KINDS } from '../stylepicker/types'
import { WRITE_CONTENT_INPUT } from './content'
import { GENERATED_DESIGN_SCHEMA } from './generate'
import { TEMPLATE_SEARCH_INPUT } from './templates'
import { CRITIC_GUIDE, DESIGN_CHECK_INPUT } from './critic'
import { fontGuide } from './validate'
import { SVG_ASSET_SEARCH_TOOL, svgAssetInsertTool } from './svg-asset-tools'
import { SOUND_SEARCH_TOOL } from '@gladoffice/platform/library-search-tools'
import { PICTURE_TYPES } from '@gladoffice/platform/picture-mediums.mjs'

export const WEBSITE_SEMANTICS =
  'On websites, give each band a group with role "section" and a kind (nav first, footer last), each page its role and one title, and each picture alt.'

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
  /** with an image library */
  pictures: AgentToolCapability[]
  /** while the user's AI provider makes pictures (docs/spec/generated-pictures.md) */
  generated: AgentToolCapability[]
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

/** The in-app `guide` topics: the op groups and the fonts (the design guide is in the prompt). */
export function artboardGuideTopics(): GuideTopic[] {
  if (topicsFrom !== designOpCatalogBody()) topics = undefined
  topicsFrom = designOpCatalogBody()
  topics ??= [
    ...designGuideTopics(),
    { name: 'fonts', summary: 'the self-hosted font families by script', text: fontGuide },
    { name: 'check', summary: 'issues and fixes', text: () => CRITIC_GUIDE },
  ]
  return topics
}

/**
 * Tools for every design (`common`), for presentations (`slides`) and, with a template
 * library, the template tools (docs/spec/ai.md, Content first and template tools).
 */
export function artboardTools(): ArtboardTools {
  const catalog = designOpCatalogBody()
  if (cache && madeFrom === catalog) return cache
  madeFrom = catalog
  // the op names once, in design_apply's description by guide topic (no enum: the CLI's MCP
  // schemas list none either, mcp-op-names.test.ts; the surface checks each op's name)
  const opsSchema = {
    type: 'array',
    items: { type: 'object', properties: { op: { type: 'string' } }, required: ['op'] },
    description: 'design ops, each with "op" and the fields its guide topic lists',
  }
  const pageInput = {
    type: 'integer',
    description: '0-based page index (default: every page)',
  }
  const common: AgentToolCapability[] = [
    { tool: guideTool(artboardGuideTopics()), effect: 'read' },
    {
      tool: tool(
        'design_read',
        'Pages and elements: ids, roles, section kinds, geometry in page px, text, styles, image sources and alt, {{fields}}, and slide layouts and notes.',
        {
          type: 'object',
          properties: {
            page: pageInput,
            masters: { type: 'boolean', description: "instead: a deck's master and layouts" },
            texts: { type: 'boolean', description: 'texts for writeTexts' },
          },
        },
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
        `Edit the open design with ops. Atomic; one undo step. Ops by guide topic: ${catalog.groups
          .map((g) => `${g.name} (${g.ops.join(', ')})`)
          .join('; ')}.`,
        { type: 'object', properties: { ops: opsSchema }, required: ['ops'] },
      ),
      effect: 'edit',
    },
    {
      tool: tool(
        'write_design',
        `Replace all pages with a free-form design (guide elements, addElement); never for local edits. ${WEBSITE_SEMANTICS} Validator errors reject it. One undo step.`,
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
        'Use items for document-wide colours/fonts/lines/shapes, one requested item at a time (item to option id; design_read shows recorded items; unknown options return choices). Also accepts palette (whole: backgrounds and text too, kept readable; accents: accent colors) and a self-hosted font family for all text. One undo step.',
        {
          type: 'object',
          properties: {
            items: {
              type: 'object',
              additionalProperties: { type: 'string' },
            },
            palette: { type: 'array', items: { type: 'string' }, description: '2-8 CSS colors' },
            mode: { enum: ['whole', 'accents'] },
            font: { type: 'string' },
          },
        },
      ),
      effect: 'edit',
    },
  ]
  common.push({
    tool: tool(
      'measure_text',
      'Size of a text before placing: {width, height, lines} in px. Wraps at width, else one line per paragraph. text with style fields, or id of a text element.',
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
        'Find pictures in the GladOffice picture library (ready pictures): query words match subjects (business/finance, food/desserts-baking, …) and styles; id (an image element) ranks them for that frame. Each hit: name, subject, styles, aspect.',
        {
          type: 'object',
          properties: {
            query: { type: 'string' },
            id: { type: 'string' },
            type: { enum: PICTURE_TYPES },
            limit: { type: 'integer', minimum: 1, maximum: 20, description: 'default 8' },
          },
        },
      ),
      effect: 'read',
    },
    {
      tool: tool(
        'picture_replace',
        'Put a library picture (name from picture_search) into an image element, cropped to its frame. One undo step.',
        {
          type: 'object',
          properties: { id: { type: 'string' }, name: { type: 'string' } },
          required: ['id', 'name'],
        },
      ),
      effect: 'edit',
    },
  ]
  const generated: AgentToolCapability[] = [
    {
      tool: tool(
        'generate_picture',
        "Have the user's own AI provider draw one picture from prompt, which costs the user money and asks them first: only when they ask for a generated picture, or no library picture fits. Into the image element id in its frame's shape, else a new picture on the current page; with change, the picture in id is sent and comes back changed as prompt says. One undo step.",
        {
          type: 'object',
          properties: {
            prompt: { type: 'string', maxLength: 4000, description: 'subject, setting, style' },
            id: { type: 'string' },
            shape: { enum: ['landscape', 'square', 'portrait'], description: 'without id' },
            change: { type: 'boolean', description: 'with id' },
          },
          required: ['prompt'],
        },
      ),
      effect: 'edit',
    },
  ]
  const svgAssets: AgentToolCapability[] = [
    SVG_ASSET_SEARCH_TOOL,
    svgAssetInsertTool(
      "Insert an SVG asset (id from svg_asset_search): into the image element id (cropped to its frame), else as a new picture on the current page: width px (default 40 % of the page), top left at x, y (default centred). motion: one of the asset's motions, inserts its parts as native groups that play it (not with id); travel in the answer is the px/s to move a walker by. One undo step.",
      {
        id: { type: 'string' },
        motion: { type: 'string' },
        width: { type: 'number' },
        x: { type: 'number' },
        y: { type: 'number' },
      },
    ),
  ]
  const slides: AgentToolCapability[] = [
    SOUND_SEARCH_TOOL,
    {
      tool: tool(
        'add_slide',
        'Add a slide made from a layout (its empty placeholders) after a slide. One undo step.',
        {
          type: 'object',
          properties: {
            layout: { type: 'string', description: 'layout id or name (design_read)' },
            after: { type: 'integer', description: '0-based (default: the last)' },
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
        'Search the GladOffice template catalogue (any language): ids with name, category, size, page count, description and tags, page roles of the first hits and how many entries each page is made for (pageEntries), and the recommended hit. category or kind narrows it; the video categories belong to kind video alone.',
        TEMPLATE_SEARCH_INPUT,
      ),
      effect: 'read',
    },
    {
      tool: tool(
        'apply_template',
        'Apply a template from template_search. sampleContent: true, an empty document or a video takes it whole with its sample text; a document with content is refused (restyle_design changes its colours and fonts, write_content with a template lays its content out again). templatePage (from 1): adds it after page (default: current; replaces an empty page), or with layout lays page out with it. One undo step.',
        {
          type: 'object',
          properties: {
            id: { type: 'string' },
            sampleContent: { type: 'boolean' },
            templatePage: { type: 'integer' },
            page: { type: 'integer' },
            layout: { type: 'boolean' },
          },
          required: ['id'],
        },
      ),
      effect: 'edit',
    },
    {
      tool: tool(
        'write_content',
        'Write new content or restart; never for local edits. Outline only the requested sections/modules, then write one entry per page with its role and real text, never layout or filler. Uses template (a same-kind id from template_search), else the open design, else one picked for topic. Replaces every page; one undo step.',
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
    SOUND_SEARCH_TOOL,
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
  cache = { common, pictures, generated, svgAssets, slides, templates, styles, video }
  return cache
}
