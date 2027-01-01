// SPDX-License-Identifier: Apache-2.0
import type { AgentToolCapability } from '@gladoffice/platform'
import { schemaOpsArray } from '@gladoffice/platform/op-catalog'
import { textOpCatalogBody } from './text-ops'
import { projectTools } from '../project/agent'

/**
 * The Code & Text agent's tools (docs/spec/agent-editors.md): `text_read` and
 * `text_apply` share their names and the `ops` schema with the MCP tools, which
 * take a file path where these act on the open file. Pure data for the CLI's
 * parity test.
 */

let cache: AgentToolCapability[] | undefined

export function textTools(): AgentToolCapability[] {
  if (cache) return cache
  const catalog = textOpCatalogBody()
  const opsSchema = {
    ...schemaOpsArray(catalog),
    description: 'JSON array of text ops, every entry with "op"',
  }
  cache = [
    {
      tool: {
        name: 'text_read',
        description:
          'The open text file as numbered lines (at most 400 lines or 24,000 characters per call), with the line count and where the next page starts.',
        inputSchema: {
          type: 'object',
          properties: {
            from: { type: 'integer', description: 'first 1-based line (default 1)' },
            count: { type: 'integer', description: 'number of lines (default and maximum 400)' },
          },
        },
      },
      effect: 'read',
    },
    {
      tool: {
        name: 'text_apply',
        description:
          'Edit the open text file with a batch of ops: replaceLines, insert, replaceText (exact text or regex, unique unless all), applyDiff (a unified diff), changeCase, sortLines, removeDuplicateLines, removeEmptyLines and trimLines. Line numbers are 1-based and live within the batch. Atomic; the file keeps its line ending, encoding and byte-order mark. One undoable change.',
        inputSchema: { type: 'object', properties: { ops: opsSchema }, required: ['ops'] },
      },
      effect: 'edit',
    },
    {
      tool: {
        name: 'text_diff',
        description:
          'A unified diff from the file as it is on disk now to the open text: what saving would change. applyDiff takes such a diff.',
        inputSchema: { type: 'object', properties: {} },
      },
      effect: 'read',
    },
    ...projectTools(),
  ]
  return cache
}
