// SPDX-License-Identifier: Apache-2.0
// Which parts of a paragraph's text Word marks w:rtl (docs/spec/docs-direction-controls-ui.md).

/**
 * the scripts written right to left: Hebrew, Arabic, Syriac, Thaana, NKo, Samaritan, Mandaic;
 * U+0640, the sign that lengthens an Arabic letter, belongs to several of them and so to none
 */
const RTL_CHAR =
  /[\u0640\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}]/u
const LETTER = /\p{L}/u

/**
 * Direction of the first strong directional character (dir="auto" semantics),
 * or null if none. Only letters decide: digits, combining marks, format
 * controls and punctuation (including script-Arabic marks like the Arabic
 * comma, which are bidi-neutral despite their script) are all weak.
 */
export function firstStrongDir(text: string): 'ltr' | 'rtl' | null {
  for (const ch of text) {
    if (LETTER.test(ch)) return RTL_CHAR.test(ch) ? 'rtl' : 'ltr'
  }
  return null
}

/** l, r: a side of its own; d digit, t goes with a digit beside it, s stands between digits, m accent */
function kindOf(ch: string, own: string): string {
  if (LETTER.test(ch)) return RTL_CHAR.test(ch) ? 'r' : 'l'
  if (/[\u0660-\u0669]/.test(ch)) return 'r'
  if (ch === '\n') return own
  if (/\p{Nd}/u.test(ch)) return 'd'
  if (/[\p{Sc}%#°‰]/u.test(ch)) return 't'
  if (/\p{M}/u.test(ch)) return 'm'
  if (/[.,:/]/.test(ch)) return 's'
  return /[([{]/.test(ch) ? '(' : /[)\]}]/.test(ch) ? ')' : ' '
}

/**
 * The side of each character of a paragraph: r for the runs Word marks w:rtl, l for the others.
 * Letters go by their script; what stands between them goes where the browser's own order puts
 * it (the Unicode bidirectional algorithm: W1, W5, W7, N0 to N2), so that the runs say what the
 * page shows. A paragraph without right-to-left letters has no such run.
 */
export function runSides(text: string, bidi: boolean): string {
  if (!RTL_CHAR.test(text)) return 'l'.repeat(text.length)
  const [own, other] = bidi ? 'rl' : 'lr'
  let sides = Array.from(text, (ch) => kindOf(ch, own!).repeat(ch.length)).join('')
  // a number written onto a Latin word ("5kg") is read with it
  if (bidi) sides = sides.replace(/t*d(?:s?d|t)*(?=l)/g, (number) => 'l'.repeat(number.length))
  sides = sides.replace(
    /([lr])([^lr]+)/g,
    (_, side: string, rest: string) =>
      side + rest.replace(/^m+|t*d[dt]*/g, (weak) => side.repeat(weak.length)),
  )
  // a pair of brackets, the innermost first, goes with what it holds, or with what stands before it
  for (let pair; (pair = /\(([^()]*)\)/.exec(sides));) {
    const before = sides.slice(0, pair.index)
    const held = pair[1]!
    const side = held.includes(own!)
      ? own
      : !held.includes(other!)
        ? ' '
        : before.lastIndexOf(other!) > before.lastIndexOf(own!)
          ? other
          : own
    sides = before + side + held + side + sides.slice(pair.index + pair[0].length)
  }
  return sides
    .replace(new RegExp(`${other}[^${own}]*${other}`, 'g'), (part) => other!.repeat(part.length))
    .replace(/[^lr]/g, () => own!)
}

/** Runs cut where the side changes, each marked as Word marks it; a field stays one run. */
export function withRunSides<
  T extends { text: string; rtl?: boolean; cs?: boolean; instrField?: string; rawRPr?: string },
>(runs: T[], bidi: boolean): T[] {
  const sides = runSides(runs.map((run) => run.text).join(''), bidi)
  let at = 0
  return runs.flatMap((run) => {
    const own = sides.slice(at, (at += run.text.length))
    const { rtl: _rtl, cs: _cs, ...plain } = run
    const cut = (part: string, from: number): T =>
      ({
        ...(run.rtl && !run.rawRPr ? plain : run),
        text: run.text.slice(from, from + part.length),
        ...(part.includes('r') ? { rtl: true, cs: true } : {}),
      }) as T
    if (!own || run.instrField !== undefined) return cut(own, 0)
    return Array.from(own.matchAll(/l+|r+/g), (part) => cut(part[0], part.index))
  })
}
