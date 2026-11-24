// SPDX-License-Identifier: Apache-2.0
// Formulas in the Markdown preview: $…$ inline and $$…$$ display, rendered by
// KaTeX in this page (the preview frame runs no script). KaTeX, its stylesheet
// and its fonts load only when a document has a formula, from our own origin, and reach the
// preview frame as data URLs.
import type { MarkedExtension, Tokens } from 'marked'
import { containsMathSyntax } from '@gladoffice/markdown-docx/math-syntax'
import { mathTokenizers } from '@gladoffice/markdown-docx/math-tokens'
import { toBase64 } from '@gladoffice/platform/base64'

export interface MathSupport {
  extension: MarkedExtension
  /** KaTeX's stylesheet, its woff2 fonts as data URLs */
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
    // Keep only the woff2 source of each face, as a data URL: the preview frame is on the
    // content origin and loads nothing from the app's (docs/spec/architecture.md, Outside content)
    const byName = new Map(
      await Promise.all(
        urls.map(async ([name, url]) => {
          const bytes = new Uint8Array(
            await (await fetch(new URL(url, document.baseURI))).arrayBuffer(),
          )
          return [name, `data:font/woff2;base64,${toBase64(bytes)}`] as const
        }),
      ),
    )
    const fontCss = css.replace(/src:[^;}]*/g, (source) => {
      const name = /url\(fonts\/([^)]+\.woff2)\)/.exec(source)?.[1]
      const url = name && byName.get(name)
      return url ? `src:url(${url}) format("woff2")` : source
    })
    const render = (latex: string, displayMode: boolean) =>
      katex.renderToString(latex, {
        displayMode,
        throwOnError: false,
        output: 'htmlAndMathml',
        trust: false,
        strict: 'ignore',
      })
    // the tokenizers are shared with the preview's worker, which lexes with them
    const renderer = (token: Tokens.Generic) =>
      token.type === 'blockMath'
        ? `<p>${render(token.text as string, true)}</p>\n`
        : render(token.text as string, false)
    const extension: MarkedExtension = {
      extensions: mathTokenizers.map((tokenizer) => ({ ...tokenizer, renderer })),
    }
    return { extension, css: fontCss }
  })()
  return loading
}
