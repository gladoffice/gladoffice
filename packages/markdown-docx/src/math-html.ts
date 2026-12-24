// SPDX-License-Identifier: Apache-2.0

const MATH_NODE = /<(span|div)\b([^>]*\bdata-type="(inline|block)-math"[^>]*)>\s*<\/\1>/g

const unescapeAttr = (value: string): string =>
  value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')

/**
 * The editors' math nodes (`data-type="inline-math"` / `"block-math"` with the LaTeX in
 * `data-latex`) are empty elements that only the editor draws. In an HTML file they get
 * MathML, which browsers render natively; the node and its LaTeX stay for re-import. A
 * formula KaTeX cannot read shows its LaTeX source.
 */
export async function renderMathInHtml(html: string): Promise<string> {
  if (!/data-type="(?:inline|block)-math"/.test(html)) return html
  const katex = (await import('katex')).default
  return html.replace(MATH_NODE, (whole, tag: string, attrs: string, kind: string) => {
    const latex = /\bdata-latex="([^"]*)"/.exec(attrs)?.[1]
    if (latex === undefined) return whole
    const source = unescapeAttr(latex)
    let body: string
    try {
      body = katex.renderToString(source, {
        output: 'mathml',
        displayMode: kind === 'block',
        throwOnError: true,
      })
    } catch {
      body = `<code>${latex}</code>`
    }
    return `<${tag}${attrs}>${body}</${tag}>`
  })
}
