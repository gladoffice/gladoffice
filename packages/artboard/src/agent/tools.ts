// SPDX-License-Identifier: Apache-2.0
import type { AgentToolCapability, AgentToolDef } from '@gladoffice/platform'
import { guideTool, opNamesArray } from '@gladoffice/platform/op-catalog'
import { designGuideTopics, designOpCatalogBody } from './design-ops'
import { WRITE_CONTENT_INPUT } from './content'
import { GENERATED_DESIGN_SCHEMA } from './generate'
import { TEMPLATE_SEARCH_INPUT } from './templates'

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
  slides: AgentToolCapability[]
  /** with a template library */
  templates: AgentToolCapability[]
  /** with a style service and picker data (agent-editors.md, Visual styles and the AI) */
  styles: AgentToolCapability[]
}

let cache: ArtboardTools | undefined

/**
 * Tools for every design (`common`), for presentations (`slides`) and, with a template
 * library, the template tools (docs/spec/ai.md, Content first and template tools).
 */
export function artboardTools(): ArtboardTools {
  if (cache) return cache
  const opsSchema = {
    ...opNamesArray(designOpCatalogBody()),
    description:
      'JSON array of design ops, every entry with "op" and the fields its guide topic lists',
  }
  const pageInput = {
    type: 'integer',
    description: '0-based page index (default: every page)',
  }
  const common: AgentToolCapability[] = [
    { tool: guideTool(designGuideTopics()), effect: 'read' },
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
        'Validate the open design with the template validator: schema, colors and fills, fonts and their script coverage, shape ids, links, animations; fonts that are not GladOffice fonts (device fonts), text overflow and off-page elements are warnings.',
        { type: 'object', properties: {} },
      ),
      effect: 'read',
    },
    {
      tool: tool(
        'design_apply',
        `Edit the open design with a batch of ops. Atomic; one undo step. Ops by guide topic: ${designOpCatalogBody()
          .groups.map((g) => `${g.name} (${g.ops.join(', ')})`)
          .join('; ')}. Read guide <topic> for an op's fields before its first use.`,
        { type: 'object', properties: { ops: opsSchema }, required: ['ops'] },
      ),
      effect: 'edit',
    },
    {
      tool: tool(
        'write_design',
        'Describe a design: replace every page with the given pages of text, shape, image and line elements (fields as in design_apply addElement: guide elements). The result must pass the template validator or nothing changes. One undo step.',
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
        'Restyle the design: apply a visual style (style id, items to tune its options; items alone tune the current style), map its colors onto a palette (whole: backgrounds and text too, kept readable; accents: accent colors only) and optionally set one self-hosted font family on every text. One undo step.',
        {
          type: 'object',
          properties: {
            style: { type: 'string', description: 'a visual style id (search_styles)' },
            items: {
              type: 'object',
              description:
                'style item (colour, fonts, lines, shapes, layout, motion, texture, ornaments, icons, charts, photos) → option id',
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
        'Search the GladOffice template catalogue (any language): ids with name, category, size, page count, description and tags, the first hits with their page roles, and the recommended hit. category or kind (deck, design, site, app) narrows it.',
        TEMPLATE_SEARCH_INPUT,
      ),
      effect: 'read',
    },
    {
      tool: tool(
        'apply_template',
        'Apply a template from template_search. A document with content keeps it when the template is of its kind (deck, design, site or app): every page is redesigned with the template, its text in the template slots of its role (what has no slot goes to the notes in a deck, to a new page elsewhere). sampleContent: true, or an empty document, takes the template whole with its sample text. One undo step.',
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
        'Write the whole document as content by role, never layout: one entry per page (an outline first; a deck: title slide, sections, content, stats, team, closing; a website: home, services, pricing, contact pages; an app: its screens; a design: usually one page), each with its role and its title, subtitle, body, bullets, cta, stats, items, people and so on. GladOffice lays the pages out with template (an id from template_search, of the document’s kind), else the open document’s design when it has one, else a template it picks for topic. Replaces every page; one undo step.',
        WRITE_CONTENT_INPUT,
      ),
      effect: 'edit',
    },
  ]
  const styles: AgentToolCapability[] = [
    {
      tool: tool(
        'search_styles',
        'Find visual styles by words in any language (a style, mood, era or craft); no query recommends styles for this document, nearest its current style. Answers ids with name and category; restyle_design {style} applies one.',
        {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description:
                'words in any language (a style, mood, era or craft); empty: recommendations',
            },
            limit: { type: 'integer', minimum: 1, maximum: 20, description: 'default 8' },
          },
        },
      ),
      effect: 'read',
    },
  ]
  cache = { common, slides, templates, styles }
  return cache
}
