// SPDX-License-Identifier: Apache-2.0
// A file's own script that never returns would hang the app where the browser runs the content
// frame in the app's process (docs/spec/svg-editor.md, Import safety): each loop of it first
// calls the page's `__gladLoop` (GUARD, packages/artboard/src/code/page-policy.mjs).
import { escapeMarkup } from '@gladoffice/platform/escape'
import { trustedHtml } from '@gladoffice/platform/trusted-types'

/** a script element with content, not one closed in its own tag */
const SCRIPT = /(<script\b(?:[^>]*[^/>])?>)([^]*?)(<\/script\s*>)/gi
const LOOP = /^(For|While|Do)Statement$/

/** The code with the call in every loop's body, on the same lines; null: no loop, or unreadable. */
async function withCalls(code: string): Promise<string | null> {
  const { parser } = await import('@lezer/javascript')
  const marks: [at: number, text: string][] = []
  let readable = true
  parser.parse(code).iterate({
    enter: ({ type, node }) => {
      if (type.isError) readable = false
      if (!LOOP.test(type.name)) return
      let body = node.lastChild
      if (type.name === 'DoStatement') {
        body = node.firstChild!.nextSibling
        while (body?.name.endsWith('Comment')) body = body.nextSibling
      }
      if (body) marks.push([body.from, '{__gladLoop();'], [body.to, '}'])
    },
  })
  if (!readable || !marks.length) return null
  // at one place, an inner loop's closing brace and an outer one's are the same text
  marks.sort(([a], [b]) => a - b)
  let out = ''
  let from = 0
  for (const [at, text] of marks) {
    out += code.slice(from, at) + text
    from = at
  }
  return out + code.slice(from)
}

/** `markup` with the loops of its scripts guarded; a script the parser cannot read stays as it is. */
export async function guardLoops(markup: string): Promise<string> {
  let out = ''
  let from = 0
  for (const { index, 0: whole, 1: open, 2: content, 3: close } of markup.matchAll(SCRIPT)) {
    const read = new DOMParser().parseFromString(
      trustedHtml(`<a>${content}</a>`),
      'text/xml',
    ).documentElement
    const code = read.localName === 'a' ? await withCalls(read.textContent!) : null
    if (code === null) continue
    out += markup.slice(from, index) + open + escapeMarkup(code) + close
    from = index + whole.length
  }
  return out + markup.slice(from)
}
