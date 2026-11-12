// SPDX-License-Identifier: Apache-2.0
/**
 * The notebook as the agent reads it (docs/spec/viewers.md, AI): each cell's source and
 * its outputs as text; HTML outputs as their text, pictures named, never sent. Loaded with
 * the first agent call.
 */
import { htmlText } from '@gladoffice/viewer-email/sanitize'
import type { ViewerReader } from '@gladoffice/viewer-kit'
import { stripAnsi } from './ansi'
import type { Cell, Notebook, Output } from './nbformat'

const PARTS = ['cells']
/** an output's own text first, then its HTML as text, then the rest */
const TEXTS = ['text/markdown', 'text/plain']
const OTHER_TEXTS = ['text/latex', 'application/json']

function outputText(output: Output): string {
  if (output.type === 'stream') return stripAnsi(output.text)
  if (output.type === 'error')
    return stripAnsi(output.traceback.join('\n') || `${output.ename}: ${output.evalue}`)
  const { data } = output
  const text = TEXTS.find((mime) => data[mime] !== undefined)
  if (text) return stripAnsi(data[text]!)
  if (data['text/html'] !== undefined) return htmlText(data['text/html'])
  const other = OTHER_TEXTS.find((mime) => data[mime] !== undefined)
  if (other) return data[other]!
  const picture = Object.keys(data).find((mime) => mime.startsWith('image/'))
  return picture ? `[picture: ${picture}]` : `[output: ${Object.keys(data).join(', ')}]`
}

const cell = (c: Cell, index: number) => ({
  n: index + 1,
  type: c.type,
  ...(c.type === 'code' && c.executionCount !== null ? { execution: c.executionCount } : {}),
  source: c.source,
  ...(Object.keys(c.attachments).length ? { pictures: Object.keys(c.attachments) } : {}),
  ...(c.outputs.length ? { outputs: c.outputs.map(outputText) } : {}),
})

export function notebookReader(notebook: Notebook): ViewerReader {
  const count = (type: Cell['type']) => notebook.cells.filter((c) => c.type === type).length
  return {
    async info() {
      return {
        language: notebook.language,
        cells: notebook.cells.length,
        code: count('code'),
        markdown: count('markdown'),
        parts: PARTS,
      }
    },
    async read({ part = 'cells' }) {
      if (part !== 'cells')
        throw new Error(`Unknown part "${part}"; the parts are ${PARTS.join(', ')}.`)
      return { data: notebook.cells.map(cell) }
    },
  }
}
