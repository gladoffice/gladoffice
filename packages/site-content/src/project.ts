// SPDX-License-Identifier: Apache-2.0
// The website project a collection belongs to (docs/spec/site-content.md, 1, C and 8): a repository
// can hold several.
import type { Framework } from '@gladoffice/platform/github-place'

interface Kind {
  /** its settings or GladOffice's article design, behind the project's folder */
  mark: RegExp
  content: string
  /** GladOffice's design of an article: its stylesheets in the order the site loads them, and its texts */
  styles: string[]
  texts: string
}
const KINDS: Record<Framework, Kind> = {
  astro: {
    mark: /^(.*\/)?(?:astro\.config\.\w+|src\/styles\/article\.css)$/,
    content: 'src/content/',
    styles: ['src/styles/tokens.css', 'src/styles/site.css', 'src/styles/article.css'],
    texts: 'src/content/blog.json',
  },
  hugo: {
    mark: /^(.*\/)?(?:(?:config\/_default\/)?(?:hugo|config)\.(?:toml|ya?ml|json)|static\/css\/article\.css)$/,
    content: 'content/',
    styles: ['static/tokens.css', 'static/css/site.css', 'static/css/article.css'],
    texts: 'assets/blog.json',
  },
}

/**
 * The project whose content is at `at`, else one of GladOffice's whose folder holds it; `design`
 * where it has GladOffice's article design.
 */
export function projectAt(paths: Iterable<string>, at: string) {
  const all = new Set(paths)
  const found = (Object.keys(KINDS) as Framework[]).flatMap((framework) => {
    const { mark, content, styles, texts } = KINDS[framework]
    return [...all].flatMap((path) => {
      const match = mark.exec(path)
      const folder = match?.[1] ?? ''
      if (!match || !at.startsWith(folder)) return []
      const sheets = styles.map((name) => folder + name)
      const design = all.has(sheets.at(-1)!) ? { styles: sheets, texts: folder + texts } : undefined
      return { framework, folder, design, holds: `${at}/`.startsWith(folder + content) }
    })
  })
  return found.find(({ holds }) => holds) ?? found.find(({ design }) => design)
}
