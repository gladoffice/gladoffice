// SPDX-License-Identifier: Apache-2.0
/**
 * Save As PDF (docs/spec/viewers.md, Notebook): the cells laid out as text by the viewers'
 * small PDF writer: Markdown as its text, code in a monospaced face with its prompt, and
 * the outputs' text and PNG or JPEG pictures. Loaded only on Save As PDF.
 */
import { fromBase64 } from '@gladoffice/platform/base64'
import { htmlText } from '@gladoffice/viewer-email/sanitize'
import { textPdf, type PdfBlock } from '@gladoffice/viewer-email/text-pdf'
import { stripAnsi } from './ansi'
import type { Notebook } from './nbformat'
import { markdownText, type Tools } from './render'

async function notebookBlocks(notebook: Notebook, tools: Tools): Promise<PdfBlock[]> {
  const blocks: PdfBlock[] = []
  for (const cell of notebook.cells) {
    if (cell.type === 'markdown') {
      blocks.push({ kind: 'text', text: await markdownText(tools, cell.source) })
      continue
    }
    if (cell.type === 'raw') {
      blocks.push({ kind: 'mono', text: cell.source })
      continue
    }
    blocks.push({ kind: 'label', text: `In [${cell.executionCount ?? ' '}]:` })
    blocks.push({ kind: 'mono', text: cell.source })
    for (const output of cell.outputs) {
      if (output.type === 'stream') blocks.push({ kind: 'mono', text: stripAnsi(output.text) })
      else if (output.type === 'error')
        blocks.push({
          kind: 'mono',
          text: stripAnsi(output.traceback.join('\n') || `${output.ename}: ${output.evalue}`),
        })
      else {
        const { data } = output
        const picture = ['image/png', 'image/jpeg'].find((mime) => data[mime] !== undefined)
        if (picture) {
          try {
            blocks.push({
              kind: 'picture',
              mimeType: picture,
              bytes: fromBase64(data[picture]!.replace(/\s/g, '')),
            })
          } catch {
            // a picture that is not base64 is left out
          }
        } else if (data['text/html'] !== undefined)
          blocks.push({ kind: 'mono', text: htmlText(await tools.sanitize(data['text/html'])) })
        else if (data['text/markdown'] !== undefined)
          blocks.push({ kind: 'text', text: await markdownText(tools, data['text/markdown']) })
        else if (data['text/latex'] !== undefined)
          blocks.push({ kind: 'mono', text: data['text/latex'] })
        else if (data['text/plain'] !== undefined)
          blocks.push({ kind: 'mono', text: stripAnsi(data['text/plain']) })
      }
    }
  }
  return blocks
}

export async function notebookPdf(
  notebook: Notebook,
  title: string,
  tools: Tools,
  options: { standardFonts?: boolean } = {},
): Promise<Uint8Array> {
  return textPdf(await notebookBlocks(notebook, tools), { title, ...options })
}
