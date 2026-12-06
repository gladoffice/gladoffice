// SPDX-License-Identifier: Apache-2.0
// The app assistants' tool names, which the command line and MCP must not name unless one of
// their tools or ops shares the name (docs/spec/agent-editors.md, Guides per surface).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { AGENT_TOOLS as DOCS_APP_TOOLS } from '@gladoffice/docs-core/ai/tools'
import { textTools } from '@gladoffice/code/agent/tools'
import { musicTools } from '@gladoffice/music/agent/surface'
import { audioTools } from '@gladoffice/audio/agent/surface'
import { artboardTools } from '@gladoffice/artboard/agent/tools'
import { IN_APP_TOOLS } from '../src/surface'

/** The Sheets assistant's tool names, read from its source (its module needs the app's window types). */
export function sheetsAppTools(): string[] {
  const source = readFileSync(
    join(__dirname, '../../../apps/sheets/src/renderer/ai/tools/definitions.ts'),
    'utf8',
  )
  const list = source.slice(source.indexOf('export const WORKBOOK_TOOLS'))
  const names = [...list.matchAll(/^ {4}name: '([a-z_]+)'/gm)].map((m) => m[1]!)
  if (!names.includes('get_workbook_context')) throw new Error('the Sheets tool list moved')
  return names
}

/** every app assistant's tool names, once each */
export function appToolNames(): string[] {
  return [
    ...new Set([
      ...IN_APP_TOOLS,
      ...DOCS_APP_TOOLS.map((t) => t.name),
      ...sheetsAppTools(),
      ...textTools().map((t) => t.tool.name),
      ...musicTools().map((t) => t.tool.name),
      ...audioTools().map((t) => t.tool.name),
      ...Object.values(artboardTools())
        .flat()
        .map((t) => t.tool.name),
    ]),
  ]
}
