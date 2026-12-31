// SPDX-License-Identifier: Apache-2.0
/**
 * What a bug report may show of an error's message and stack (docs/spec/quality.md, Bug
 * reports): no file name, no path and no text of the document. It rather clears too much.
 */
import { ALIASES, CATEGORY_FORMATS } from './format-categories'

const EXTENSIONS = [
  ...Object.values(CATEGORY_FORMATS).flat(),
  ...Object.keys(ALIASES),
  // opened (conversions.json) but in no category
  'mjs|cjs|jsx|tsx|c|cpp|cc|h|hpp|java|kt|go|rs|rb|php|swift|cs|lua|r|pl|bat|ps1|ttc|otc|mscx',
].join('|')

/** a message's characters read at most: the patterns below take the square of it */
const MAX_MESSAGE = 1000

/** What a browser quotes of the program, never of a document, and the app's own addresses. */
const KEPT =
  /(\((?:reading|setting|evaluating) '[\w$.#[\]()]{1,80}'\)|Failed to (?:execute|construct) '\w+'(?: on '\w+')?|can't access property "[\w$]{1,60}"|https?:\/\/(?:(?:[\w-]+\.)*gladoffice\.com|localhost)(?::\d+)?\/[\w./-]*)/

/** Parser errors that show their source without quotes, or in quotes that hold more quotes. */
const SOURCES: [RegExp, string][] = [
  // Chromium: Unexpected token 'S', ..."note": Salary of "... is not valid JSON
  [/(?:Unexpected token |\.\.\.|")[\s\S]*is not valid JSON/g, '<text> is not valid JSON'],
  [/(XML Parsing Error: [\w ]+)[\s\S]*/g, '$1'],
  [/(tag mismatch: )[\s\S]*/g, '$1<text>'],
  [/(URL constructor: |fetch: ).* is not a valid URL/g, '$1<text> is not a valid URL'],
  [/Cannot convert [\s\S]* to a BigInt/g, 'Cannot convert <text> to a BigInt'],
]

/** Quoted text; from the first to the last `"`, as the text between may hold some too. */
const QUOTED =
  /".*"|".*$|(?<!\w)'.*?'(?!\w)|[“„][^“”„]*[”“]|[«»‹›「『][^«»‹›「」『』]*[«»‹›」』]|‘.*?’(?!\w)/g
const QUOTED_FILE = new RegExp(`\\.(?:${EXTENSIONS}).$`, 'iu')

/** a path from its root to the last file name on the line, else to the line's end */
const PATH = new RegExp(
  `(?<![\\w.:/<-])(?:file:/*|[a-z]:[\\\\/]|\\\\\\\\|~?/)(?=[^\\s/])(?:[^"“”<>]*\\.(?:${EXTENSIONS})(?![\\p{L}\\p{N}_])|[^"“”<>]*)`,
  'giu',
)
/** a file name and the words before it, which may be its own, back to a colon or a quote */
const FILE = new RegExp(
  `(?=\\S)((?:(?:Could not|Cannot|Can't|Failed to) \\p{L}+|and|or) )?(?:[^\\s;:<>"“”«»]|:(?!\\s)|\\s(?=[^\\s<>]))*\\.(?:${EXTENSIONS})(?![\\p{L}\\p{N}_])`,
  'giu',
)

const clearPart = (text: string): string =>
  text
    .replace(QUOTED, (quoted) => {
      const close = /.["'”“’»«›‹」』]$/.test(quoted) ? quoted.at(-1)! : ''
      const file = quoted === `${quoted[0]}<file>${close}` || QUOTED_FILE.test(quoted)
      return `${quoted[0]}${file ? '<file>' : '<text>'}${close}`
    })
    // a tag of the document's markup, not one of the placeholders
    .replace(/<\/?(?!(?:file|text)>)[\p{L}_][^<>]*>/gu, '<tag>')
    // a cell's sheet: Salaries 2026!B4
    .replace(/[^:;"'<>]*!(?=\$?[A-Z]{1,3}\$?\d)/g, '<text>!')
    .replace(PATH, (path) => (/^file:/i.test(path) ? 'file:<path>' : '<path>'))
    .replace(/\b(?!file:)[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi, '<url>')
    .replace(FILE, (_, words: string | undefined) => `${words ?? ''}<file>`)

/** The names of the open files, with and without their extension, and `blob:` and `data:`. */
function withoutNames(text: string, fileNames: string[]): string {
  const names = new Set<string>()
  for (const raw of fileNames) {
    const name = raw.trim()
    // a name this short would blank out ordinary words
    if (name.length < 3) continue
    names.add(name)
    names.add(encodeURIComponent(name))
    const stem = name.replace(/\.[^.\s]{1,10}$/, '')
    if (stem !== name && stem.length >= 3) names.add(stem)
  }
  let out = text
  for (const name of [...names].sort((a, b) => b.length - a.length))
    out = out.split(name).join('<file>')
  return out
    .replace(/\bblob:[^\s)'"]+/g, 'blob:<url>')
    .replace(/(?<![\w-])data:(?:[\w.+-]+\/[\w.+-]+)?[;,][^\s)'"]*/gi, 'data:<…>')
}

/** An error's message, cleared: its first line, as a parser shows its source in the next ones. */
export function reportMessage(text: string, fileNames: string[]): string {
  let out = withoutNames(text, fileNames)
  for (const [pattern, shown] of SOURCES) out = out.replace(pattern, shown)
  const line = out.trim().split('\n')[0]!
  const whole = line.length <= MAX_MESSAGE
  // never half a surrogate pair, which an address cannot hold; cut-text.ts would bring the
  // editors' FileMenu chunk into the shell
  const kept = whole ? line : `${line.slice(0, MAX_MESSAGE).replace(/[\uD800-\uDBFF]$/, '')}…`
  return kept
    .split(KEPT)
    .map((part, i) => (i % 2 ? part : clearPart(part)))
    .join('')
}

/** a line that names code and where it is: `at f (address:1:2)`, or `f@address:1:2` */
const FRAME =
  /^\s*at (?:(?:async|new|get|set) )*(?:\S+ (?:\[as \S+\] )?\((?:.*:\d+|<anonymous>|native|index \d+|blob:<url>|data:<…>)\)|\S+:\d+|<anonymous>)$|^[^\s@]*(?: (?:code|handler)\S*)?@(?:|\[native code\]|blob:<url>|\S+:\d+)$/

/** An error's stack, cleared: the message it may start with, and the lines that name code. */
export function reportStack(stack: string, fileNames: string[]): string {
  const lines = withoutNames(stack, fileNames).split('\n')
  const first = lines.findIndex((line) => FRAME.test(line))
  const head = first < 0 ? lines : lines.slice(0, first)
  const frames = first < 0 ? [] : lines.slice(first).filter((line) => FRAME.test(line))
  return [
    ...(head.length ? [reportMessage(head.join('\n'), [])] : []),
    // code loaded from a folder of the user's
    ...frames.map((line) =>
      line.replace(/([(@]|at )(file:|(?=[/\\~]|[a-z]:[\\/])).*?(\)?)$/i, '$1$2<path>$3'),
    ),
  ].join('\n')
}
