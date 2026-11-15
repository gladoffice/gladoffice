// SPDX-License-Identifier: Apache-2.0
/**
 * Static code highlighting with the Lezer parsers Code & Text's CodeMirror uses: Python,
 * and JavaScript or TypeScript kernels; any other language shows as plain text. Spans carry
 * `tok-*` classes (`classHighlighter`). Each parser, and the highlighter with it, loads on use.
 */
import type { Parser } from '@lezer/common'
import { escapeMarkup } from '@gladoffice/platform/escape'

async function parserFor(language: string): Promise<Parser | null> {
  if (language === 'python' || language === 'python3') return (await import('@lezer/python')).parser
  if (/^(javascript|typescript|js|ts|node\.?js)$/.test(language)) {
    const { parser } = await import('@lezer/javascript')
    return /^t/.test(language) ? parser.configure({ dialect: 'ts' }) : parser
  }
  return null
}

/** code as highlighted HTML in the notebook's language */
export async function highlighter(language: string): Promise<(code: string) => string> {
  const parser = await parserFor(language)
  if (!parser) return escapeMarkup
  const { classHighlighter, highlightCode } = await import('@lezer/highlight')
  return (code) => {
    let out = ''
    highlightCode(
      code,
      parser.parse(code),
      classHighlighter,
      (text, classes) => {
        out += classes
          ? `<span class="${classes}">${escapeMarkup(text)}</span>`
          : escapeMarkup(text)
      },
      () => {
        out += '\n'
      },
    )
    return out
  }
}
