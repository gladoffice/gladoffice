// SPDX-License-Identifier: Apache-2.0
import type { AgentToolCapability, AgentToolDef } from '@gladoffice/platform'
import { schemaOpsArray } from '@gladoffice/platform/op-catalog'
import { DESIGN_ELEMENT_FIELDS, designOpCatalogBody } from './design-ops'
import { GENERATED_DESIGN_SCHEMA } from './generate'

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

let cache: { common: AgentToolCapability[]; slides: AgentToolCapability[] } | undefined

/** Tools for every design (`common`) and, for presentations, the slide tools. */
export function artboardTools(): { common: AgentToolCapability[]; slides: AgentToolCapability[] } {
  if (cache) return cache
  const opsSchema = {
    ...schemaOpsArray(designOpCatalogBody()),
    description: 'JSON array of design ops, every entry with "op"',
  }
  const pageInput = {
    type: 'integer',
    description: '0-based page index (default: every page)',
  }
  const common: AgentToolCapability[] = [
    {
      tool: tool(
        'design_read',
        'Pages and elements of the open design: element ids, type, geometry in page px, text with font and color, fills, image sources and the {{field}} placeholders; for a presentation also each slide’s layout, notes and the layouts. page narrows to one page.',
        { type: 'object', properties: { page: pageInput } },
      ),
      effect: 'read',
      undo: 'none',
    },
    {
      tool: tool(
        'design_check',
        'Validate the open design with the template validator: schema, colors and fills, self-hosted fonts and their script coverage, shape ids, links, animations; text overflow and off-page elements are warnings.',
        { type: 'object', properties: {} },
      ),
      effect: 'read',
      undo: 'none',
    },
    {
      tool: tool(
        'design_apply',
        `Edit the open design with a batch of ops: addElement, updateElement, removeElement, setText, setRichText, setFill, move, resize, addPage, removePage, fillFields. Atomic; one undo step. ${DESIGN_ELEMENT_FIELDS.join(' ')}`,
        { type: 'object', properties: { ops: opsSchema }, required: ['ops'] },
      ),
      effect: 'source-edit',
      undo: 'tail-only',
    },
    {
      tool: tool(
        'write_design',
        'Describe a design: replace every page with the given pages of text, shape, image and line elements (fields as in design_apply addElement). The result must pass the template validator or nothing changes. One undo step.',
        {
          type: 'object',
          properties: { document: GENERATED_DESIGN_SCHEMA },
          required: ['document'],
        },
      ),
      effect: 'source-edit',
      undo: 'tail-only',
    },
    {
      tool: tool(
        'restyle_design',
        'Restyle the design: map its colors onto a palette (whole: backgrounds and text too, kept readable; accents: accent colors only) and optionally set one self-hosted font family on every text. One undo step.',
        {
          type: 'object',
          properties: {
            palette: { type: 'array', items: { type: 'string' }, description: '2-8 CSS colors' },
            mode: { enum: ['whole', 'accents'] },
            font: { type: 'string', description: 'a self-hosted font family' },
          },
        },
      ),
      effect: 'source-edit',
      undo: 'tail-only',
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
      effect: 'source-edit',
      undo: 'tail-only',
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
      effect: 'source-edit',
      undo: 'tail-only',
    },
  ]
  cache = { common, slides }
  return cache
}
