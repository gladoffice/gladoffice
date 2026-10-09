// SPDX-License-Identifier: Apache-2.0
// Formulas in the Markdown preview: $…$ inline and $$…$$ display, rendered by
// KaTeX in this page (the preview frame runs no script). KaTeX, its stylesheet
// and its fonts load only when a document has a formula, from our own origin.
import type { MarkedExtension, Tokens } from 'marked'
import { containsMathSyntax, matchInlineMath, strictInlineMathStart } from './math-syntax'

export interface MathSupport {
  extension: MarkedExtension
  /** KaTeX's stylesheet, its woff2 fonts at absolute same-origin URLs */
  css: string
}

export const containsMath = containsMathSyntax

// The package's exports do not expose dist/, so the files come from the hoisted install.
const stylesheet = import.meta.glob<string>('../../../node_modules/katex/dist/katex.min.css', {
  query: '?raw',
  import: 'default',
})
const fonts = import.meta.glob<string>('../../../node_modules/katex/dist/fonts/*.woff2', {
  query: '?url',
  import: 'default',
})

let loading: Promise<MathSupport> | undefined

export function loadMath(): Promise<MathSupport> {
  loading ??= (async () => {
    const [{ default: katex }, css, urls] = await Promise.all([
      import('katex'),
      Object.values(stylesheet)[0]!(),
      Promise.all(
        Object.entries(fonts).map(
          async ([path, load]) => [path.split('/').pop()!, await load()] as const,
        ),
      ),
    ])
    const byName = new Map(urls)
    // Keep only the woff2 source of each face, at an absolute URL the preview frame can load.
    const fontCss = css.replace(/src:[^;}]*/g, (source) => {
      const name = /url\(fonts\/([^)]+\.woff2)\)/.exec(source)?.[1]
      const url = name && byName.get(name)
      return url ? `src:url(${new URL(url, document.baseURI).href}) format("woff2")` : source
    })
    const render = (latex: string, displayMode: boolean) =>
      katex.renderToString(latex, {
        displayMode,
        throwOnError: false,
        output: 'htmlAndMathml',
        trust: false,
        strict: 'ignore',
      })
    const extension: MarkedExtension = {
      extensions: [
        {
          name: 'blockMath',
          level: 'block',
          start: (src: string) => {
            const at = src.search(/^\$\$/m)
            return at < 0 ? undefined : at
          },
          tokenizer(src: string) {
            const match = /^\$\$([\s\S]+?)\$\$[ \t]*(?:\n|$)/.exec(src)
            if (match) return { type: 'blockMath', raw: match[0], text: match[1]!.trim() }
            return undefined
          },
          renderer: (token: Tokens.Generic) => `<p>${render(token.text as string, true)}</p>\n`,
        },
        {
          name: 'inlineMath',
          level: 'inline',
          start: (src: string) => {
            const at = strictInlineMathStart(src)
            return at < 0 ? undefined : at
          },
          tokenizer(src: string) {
            const match = matchInlineMath(src)
            if (match) return { type: 'inlineMath', raw: match.raw, text: match.latex }
            return undefined
          },
          renderer: (token: Tokens.Generic) => render(token.text as string, false),
        },
      ],
    }
    return { extension, css: fontCss }
  })()
  return loading
}
