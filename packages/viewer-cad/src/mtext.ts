// SPDX-License-Identifier: Apache-2.0
/**
 * The plain text of a DXF string (docs/spec/viewers.md, CAD drawing): MTEXT's formatting
 * codes removed and its paragraph breaks kept, and the `%%`, `\U+` and caret (`^J`) codes TEXT
 * uses too.
 */

const SPECIAL: Record<string, string> = { c: 'Ø', d: '°', p: '±', '%': '%' }

/** `%%c`, `%%d`, `%%p`, `%%%`, `%%nnn`; `%%u` and `%%o` (underline, overline) removed */
function percentCodes(text: string): string {
  return text.replace(/%%(\d{3}|[cdpuo%])/gi, (_, code: string) => {
    if (/^\d{3}$/.test(code)) return String.fromCharCode(Number(code))
    return SPECIAL[code.toLowerCase()] ?? ''
  })
}

/** `\U+XXXX` */
function unicodeCodes(text: string): string {
  return text.replace(/\\U\+([0-9a-fA-F]{4,5})/g, (_, hex: string) =>
    String.fromCodePoint(Number.parseInt(hex, 16)),
  )
}

/** DXF caret codes: `^J` line feed, `^I` tab, `^M` carriage return (`^M^J` one break), `^ ` a caret */
function caretCodes(text: string): string {
  return text.replace(/\^M\^J|\^[JIM ]/g, (code) =>
    code === '^I' ? '\t' : code === '^ ' ? '^' : '\n',
  )
}

/** a TEXT or ATTRIB string as shown; a line break (`^J`) starts a new line */
export function plainText(text: string): string {
  return percentCodes(unicodeCodes(caretCodes(text)))
}

/** an MTEXT string's lines as shown, its formatting codes removed */
export function mtextLines(text: string): string[] {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (ch === '{' || ch === '}') continue
    if (ch !== '\\') {
      out += ch
      continue
    }
    const code = text[i + 1]
    if (code === undefined) break
    i++
    switch (code) {
      case 'P':
        out += '\n'
        break
      case 'X':
      case 'N':
        out += '\n'
        break
      case '~':
        out += ' '
        break
      case '\\':
      case '{':
      case '}':
        out += code
        break
      case 'L':
      case 'l':
      case 'O':
      case 'o':
      case 'K':
      case 'k':
        break
      case 'U':
        // \U+XXXX: kept for unicodeCodes
        out += '\\U'
        break
      case 'M': {
        // \M+nXXXX: a double-byte character in a code page; left out
        const match = /^\+\d[0-9a-fA-F]{4}/.exec(text.slice(i + 1))
        if (match) i += match[0].length
        break
      }
      case 'S': {
        // a stack: \Snum^den; or num/den or num#den, shown as num/den
        const end = text.indexOf(';', i + 1)
        const stack = text.slice(i + 1, end < 0 ? text.length : end)
        out += stack.replace(/[\^#]/, '/').replace(/^\//, '').trim()
        i = end < 0 ? text.length : end
        break
      }
      default: {
        // \A, \C, \c, \f, \F, \H, \Q, \T, \W, \p and the like run to a semicolon
        const end = text.indexOf(';', i + 1)
        if (/[ACcFfHQTWp]/.test(code) && end >= 0) i = end
        else out += code
      }
    }
  }
  return plainText(out).split('\n')
}
