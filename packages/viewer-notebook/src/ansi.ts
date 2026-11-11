// SPDX-License-Identifier: Apache-2.0
/**
 * Terminal text (tracebacks, coloured logs) as escaped HTML: ANSI SGR colours and bold become
 * classes (`ansi-red`, `ansi-bg-green`, `ansi-bold`) the page styles with theme tokens; every
 * other escape sequence is dropped. DOM-free.
 */

const NAMES = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white']

export const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// eslint-disable-next-line no-control-regex
const ESCAPES = /\x1b\[([0-9;]*)([A-Za-z])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g

/** the text without its escape sequences */
export const stripAnsi = (text: string) => text.replace(ESCAPES, '').replace(/\r(?!\n)/g, '')

export function ansiHtml(text: string): string {
  let fg: string | null = null
  let bg: string | null = null
  let bold = false
  let out = ''
  let at = 0
  const emit = (chunk: string) => {
    if (!chunk) return
    const classes = [fg && `ansi-${fg}`, bg && `ansi-bg-${bg}`, bold && 'ansi-bold'].filter(Boolean)
    const html = escapeHtml(chunk)
    out += classes.length ? `<span class="${classes.join(' ')}">${html}</span>` : html
  }
  for (const match of text.matchAll(ESCAPES)) {
    emit(text.slice(at, match.index))
    at = match.index + match[0].length
    if (match[2] !== 'm') continue
    const codes = (match[1] || '0').split(';').map(Number)
    for (let i = 0; i < codes.length; i++) {
      const code = codes[i]!
      if (code === 0) [fg, bg, bold] = [null, null, false]
      else if (code === 1) bold = true
      else if (code === 22) bold = false
      else if (code >= 30 && code <= 37) fg = NAMES[code - 30]!
      else if (code >= 90 && code <= 97) fg = NAMES[code - 90]!
      else if (code === 39) fg = null
      else if (code >= 40 && code <= 47) bg = NAMES[code - 40]!
      else if (code >= 100 && code <= 107) bg = NAMES[code - 100]!
      else if (code === 49) bg = null
      else if (code === 38 || code === 48) {
        // 256 colours: the first 16 map to the named ones; true colour is left plain
        const name = codes[i + 1] === 5 && codes[i + 2]! < 16 ? NAMES[codes[i + 2]! % 8]! : null
        if (code === 38) fg = name
        else bg = name
        i += codes[i + 1] === 5 ? 2 : codes[i + 1] === 2 ? 4 : 0
      }
    }
  }
  emit(text.slice(at))
  return out.replace(/\r(?!\n)/g, '')
}
