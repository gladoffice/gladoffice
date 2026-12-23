// SPDX-License-Identifier: Apache-2.0
// Code a table row cannot hold between backquotes (docs/spec/docs-markdown-ui.md): a row reads
// `\|` as a plain `|` in code too, so code with that text is written as `<code>` HTML. All its
// punctuation is references, which no reader takes for Markdown inside the element.
const HTML_CODE = '<code>((?:[^!-/:-@[-`{-~\\n]|&#\\d+;)+)</code>'
const AT_START = new RegExp(`^${HTML_CODE}`)
const EVERY = new RegExp(HTML_CODE, 'g')

/** A backslash the row's `\|` would take: an odd number of them before the pipe. */
export const holdsEscapedPipe = (code: string): boolean => /(?:^|[^\\])(?:\\\\)*\\\|/.test(code)

export const writtenHtmlCode = (code: string): string =>
  code.replace(/[!-/:-@[-`{-~]/g, (char) => `&#${char.charCodeAt(0)};`)

/** The `<code>` element at the start of the text, only in the form written here. */
export function matchHtmlCode(src: string): { raw: string; code: string } | undefined {
  const match = AT_START.exec(src)
  return match ? { raw: match[0], code: match[1] } : undefined
}

/** The text without such elements, which are Markdown content and not raw HTML. */
export const withoutHtmlCode = (markdown: string): string => markdown.replace(EVERY, '')
