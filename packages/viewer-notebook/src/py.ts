// SPDX-License-Identifier: Apache-2.0
/**
 * Save As PY (docs/spec/viewers.md, Notebook): the code cells joined in the percent format
 * editors run cell by cell (`# %%`), Markdown and raw cells as comments. DOM-free.
 */
import type { Notebook } from './nbformat'

export function notebookPy(notebook: Notebook): string {
  const comment = (text: string) =>
    text
      .replace(/\s+$/, '')
      .split('\n')
      .map((line) => (line ? `# ${line}` : '#'))
      .join('\n')
  const parts = notebook.cells.map((cell) => {
    if (cell.type === 'code') return `# %%\n${cell.source.replace(/\s+$/, '')}`
    return `# %% [${cell.type}]\n${comment(cell.source)}`
  })
  return `${parts.join('\n\n')}\n`
}
