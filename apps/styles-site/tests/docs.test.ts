// SPDX-License-Identifier: Apache-2.0
// The developer docs (docs/spec/docs-site.md, Acceptance): pages from the repository's own
// sources, links, translation units, delivered languages only, samples and the brand rules.
// The pure parts run on a small set of sources; the built site is checked when it is there.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import en from '../src/docs/i18n/en'
import {
  DEVELOPER_SOURCES,
  FORMAT_SOURCES,
  parseHelp,
  typeOf,
  type DocsData,
} from '../src/docs/lib/data'
import { docsPathOf, specPathOf } from '../src/docs/lib/links'
import { codeBlocks, markdownUnits, renderMarkdown } from '../src/docs/lib/markdown'
import {
  docsPages,
  linkFor,
  pageDescription,
  pageHeadTitle,
  renderPage,
  samples,
} from '../src/docs/lib/model'
import { auditFolders } from '../../../tools/site-head-audit.mjs'
import {
  isDelivered,
  pageFile,
  translator,
  unitId,
  untranslated,
} from '../src/docs/lib/translations'
import { DICTIONARIES } from '../src/docs/i18n/strings'
import { CACHE, REPO } from '../src/lib/paths.mjs'
import { SITE_LANGS } from '../src/lib/types'

const read = (path: string) => readFileSync(join(REPO, path), 'utf8')
const OUT = join(REPO, 'dist-docs')
const built = existsSync(join(OUT, 'docs.html'))

/** the real sources, with a small stand-in for what the command line prints */
const data: DocsData = {
  chrome: { theme: '', script: '', bars: {} },
  og: { width: 1200, height: 630, alt: 'GladOffice' },
  readme: read('docs/format/README.md'),
  changelog: read('docs/format/CHANGELOG.md'),
  developers: Object.fromEntries(
    Object.entries(DEVELOPER_SOURCES).map(([id, path]) => [id, read(path)]),
  ),
  formats: FORMAT_SOURCES.map((f) => ({
    id: f.id,
    markdown: read(f.markdown),
    version: {
      major: Number(new RegExp(`export const ${f.major} = (\\d+)`).exec(read(f.version))![1]),
      minor: Number(new RegExp(`export const ${f.minor} = (\\d+)`).exec(read(f.version))![1]),
    },
  })),
  cli: {
    version: 'gladoffice 1.0.0 (API 2)',
    readme: read('packages/cli/README.md'),
    commands: [
      parseHelp(
        'info',
        'Usage: gladoffice info <file> [--password <pw>]\n\nPrint metadata and a structure summary of a document.\n\nOptions:\n  --password <pw>  password for an encrypted PDF\n',
      ),
    ],
  },
  mcp: {
    api: 2,
    tools: [
      {
        name: 'info',
        description: 'Metadata and a structure summary.',
        readOnly: true,
        params: [{ name: 'file', type: 'string', required: true, description: 'path of the file' }],
      },
    ],
    errors: [{ code: 'file_not_found', exitCode: 2 }],
  },
  ops: [
    {
      domain: 'text',
      groups: [{ name: 'edit', summary: 'replace, insert and patch lines' }],
      ops: [
        {
          op: 'replaceLines',
          group: 'edit',
          signature: '{from, to, text}',
          note: 'Replace a line range',
          examples: ['{"op":"replaceLines","from":1,"to":2,"text":"x"}'],
        },
      ],
    },
  ],
  guide: {
    agents: read('apps/web/public/agents.md'),
    design: '# Design\n\n### 1. Settle the piece\n\nA brief for a design.\n',
    check: 'design_check: the verdict.\noverflow: text past its box.',
  },
}
const pages = docsPages(data)

describe('developer docs', () => {
  it('every page comes from a source of the repository, at /docs/<id>', () => {
    expect(pages.map((p) => p.id)).toEqual([
      '',
      'file-formats',
      'file-formats/glad',
      'file-formats/gladdoc',
      'file-formats/gladsheet',
      'file-formats/gladmusic',
      'file-formats/gladsound',
      'versioning',
      'samples',
      'changelog',
      'cli',
      'mcp',
      'ai-operations',
      'ai-operations/text',
      'ai-guide',
      'ai-guide/design',
      'ai-guide/check',
      'extension-bridge',
      'open-in-gladoffice',
      'exported-sites',
      'npm-packages',
      'architecture',
      'contributing',
      'security',
      'assets',
    ])
    expect(docsPathOf('', 'en')).toBe('/docs')
    expect(docsPathOf('cli', 'en')).toBe('/docs/cli')
    // the language first, as on the Help and style sites (owner, 2026-12-01)
    expect(docsPathOf('cli', 'de')).toBe('/de/docs/cli')
    expect(docsPathOf('', 'zh-TW')).toBe('/zh-TW/docs')
    // each page for developers has its title and its line from its source, on the home too
    const home = renderPage(
      pages[0]!,
      data,
      {
        lang: 'de',
        s: en,
        translate: translator(pages[0]!, 'de', {
          de: { contributing: { [unitId('# Contributing')]: '# Mitmachen' } },
        }),
      },
      pages,
    ).html
    expect(home).toContain('<a href="/de/docs/contributing"><b>Mitmachen</b><span>How to report')
    // a Help format page of an own format links its specification
    expect(specPathOf('glad')).toBe('/docs/file-formats/glad')
    expect(specPathOf('docx')).toBeUndefined()
  })

  it('the newest changelog entry of each format is the version the code reads and writes', () => {
    for (const f of data.formats) {
      const block = data.changelog.split(/^## /m).find((s) => s.startsWith(`.${f.id}\n`))
      expect(block, f.id).toBeDefined()
      const newest = /^### (\d+)\.(\d+)$/m.exec(block!)
      expect(newest?.slice(1).map(Number), f.id).toEqual([f.version.major, f.version.minor])
    }
  })

  it('a link between the sources is a docs address; another file of the repository is on GitHub', () => {
    const link = linkFor('docs/format/glad.md', 'en')
    expect(link('README.md')).toEqual({ href: '/docs/file-formats', external: false })
    expect(link('gladmusic.md#versions')).toEqual({
      href: '/docs/file-formats/gladmusic#versions',
      external: false,
    })
    expect(link('../../packages/cli/README.md')).toEqual({ href: '/docs/cli', external: false })
    expect(link('../spec/editors/design.md')).toEqual({
      href: 'https://github.com/gladoffice/gladoffice/blob/main/docs/spec/editors/design.md',
      external: true,
    })
    expect(linkFor('docs/developers/assets.md', 'en')('../../SECURITY.md').href).toBe(
      '/docs/security',
    )
    expect(link('https://gladoffice.com/agents.md')).toEqual({
      href: '/agents.md',
      external: false,
    })
    expect(link('https://example.org/')).toEqual({ href: 'https://example.org/', external: true })
    expect(linkFor('docs/format/glad.md', 'de')('README.md').href).toBe('/de/docs/file-formats')
    expect(
      linkFor('docs/developers/architecture.md', 'de')('https://gladoffice.com/docs/ai-operations')
        .href,
    ).toBe('/de/docs/ai-operations')
    // another site opens in a new tab; raw HTML in a source is never rendered
    const html = renderMarkdown(
      '# T\n\n[x](https://example.org/) <b>y</b>\n\n<script>z</script>\n',
      (u) => u,
      linkFor('docs/format/glad.md', 'en'),
    ).html
    expect(html).toContain(
      '<a href="https://example.org/" target="_blank" rel="noopener noreferrer" aria-describedby="site-external-link-hint">x</a>',
    )
    expect(html).not.toMatch(/<b>|<script>/)
  })

  it('no third-party requests: scripts, styles and fonts come from our own origin', () => {
    // a page's canonical and alternate links name our own site
    const OWN = /^(?:https?:)?\/\/(?:[a-z0-9-]+\.)?gladoffice\.com(?:\/|$)/
    /** every URL an HTML text, a style sheet or a script loads from another site */
    const outsideLoads = (text: string, kind: 'html' | 'css' | 'js') =>
      (kind === 'html'
        ? [
            ...text.matchAll(/\s(?:src|srcset|poster|data|action)="((?:https?:)?\/\/[^"]+)"/g),
            ...text.matchAll(/<link\b[^>]*\shref="((?:https?:)?\/\/[^"]+)"/g),
            ...text.matchAll(/url\(\s*(?:&quot;|["'])?((?:https?:)?\/\/[^"')&]+)/g),
          ].map((m) => m[1]!)
        : kind === 'css'
          ? [
              ...text.matchAll(/url\(\s*["']?((?:https?:)?\/\/[^"')]+)/g),
              ...text.matchAll(/@import\s+["']((?:https?:)?\/\/[^"']+)/g),
            ].map((m) => m[1]!)
          : [...text.matchAll(/\b(?:import|fetch)\s*\(\s*["'`]((?:https?:)?\/\/[^"'`]+)/g)].map(
              (m) => m[1]!,
            )
      ).filter((url) => !url.startsWith('http://www.w3.org/') && !OWN.test(url))
    for (const page of pages) {
      const body = renderPage(page, data, { lang: 'en', s: en, translate: (u) => u }, pages)
      expect(outsideLoads(body.html, 'html'), page.id).toEqual([])
    }
    // the check itself sees a remote script, style sheet and font
    expect(
      outsideLoads(
        '<script src="https://cdn.example/x.js"></script><link rel="stylesheet" href="//cdn.example/x.css">',
        'html',
      ),
    ).toHaveLength(2)
    expect(
      outsideLoads('@font-face{src:url("https://fonts.example/a.woff2")}', 'css'),
    ).toHaveLength(1)
    if (!built) return
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name)
        return statSync(path).isDirectory() ? walk(path) : [path]
      })
    for (const file of walk(OUT)) {
      const kind = /\.(html|css|js)$/.exec(file)?.[1] as 'html' | 'css' | 'js' | undefined
      if (kind) expect(outsideLoads(readFileSync(file, 'utf8'), kind), file).toEqual([])
    }
    // the policy the host sends allows no other origin for any kind of load
    const csp = /Content-Security-Policy: (.+)/.exec(
      readFileSync(join(OUT, '_headers'), 'utf8'),
    )![1]!
    for (const directive of csp.split(/;\s*/)) {
      const [name, ...sources] = directive.split(/\s+/)
      for (const source of sources)
        expect(source, `${name} ${source}`).toMatch(
          /^(?:'self'|'none'|'unsafe-inline'|'sha256-[^']+'|data:)$/,
        )
    }
  })

  it('no page skips a heading level after its title', () => {
    for (const page of pages) {
      const { html } = renderPage(page, data, { lang: 'en', s: en, translate: (u) => u }, pages)
      let level = 1
      for (const [tag, next] of html.matchAll(/<h([1-6])[^>]*>/g)) {
        expect(Number(next), `${page.id} ${tag}`).toBeLessThanOrEqual(level + 1)
        level = Number(next)
      }
    }
  })

  it('identifiers and code are never translation units; prose is, block by block', () => {
    const units = markdownUnits(
      '# Title\n\nSome `code` prose.\n\n```json\n{"op":"x"}\n```\n\n- a\n- b\n',
    )
    expect(units).toEqual(['# Title', 'Some `code` prose.', '- a\n- b'])
    const cli = pages.find((p) => p.id === 'cli')!.units
    expect(cli).toContain('Print metadata and a structure summary of a document.')
    expect(cli).toContain('password for an encrypted PDF')
    // the option, the command and the usage are not units
    expect(cli.some((u) => u === '--password <pw>' || u.startsWith('gladoffice info'))).toBe(false)
    const ops = pages.find((p) => p.id === 'ai-operations/text')!.units
    expect(ops).toEqual(['replace, insert and patch lines', 'Replace a line range'])
    const mcp = pages.find((p) => p.id === 'mcp')!.units
    expect(mcp).toContain('path of the file')
    expect(mcp).not.toContain('file')
    // a translation replaces the prose and keeps the identifiers
    const page = pages.find((p) => p.id === 'ai-operations/text')!
    const translations = {
      de: {
        [pageFile(page.id)]: { [unitId('Replace a line range')]: 'Einen Zeilenbereich ersetzen' },
      },
    }
    const body = renderPage(
      page,
      data,
      { lang: 'de', s: en, translate: translator(page, 'de', translations) },
      pages,
    )
    expect(body.html).toContain('Einen Zeilenbereich ersetzen')
    expect(body.html).toContain('<code>replaceLines</code>')
    expect(body.html).toContain('{&quot;op&quot;:&quot;replaceLines&quot;')
  })

  it('a language is published only when delivered in full, and the untranslated list is complete', () => {
    expect(isDelivered(pages, 'en', {}, undefined)).toBe(true)
    // no dictionary, or one unit missing: not published
    expect(isDelivered(pages, 'de', {}, undefined)).toBe(false)
    const all = untranslated(pages, 'de', {}, undefined)
    expect(all.ui.sort()).toEqual(Object.keys(en).sort())
    expect(all.units.length).toBe(pages.reduce((n, p) => n + p.units.length, 0))
    const full = Object.fromEntries(
      pages.map((p) => [
        pageFile(p.id),
        Object.fromEntries(p.units.map((u) => [unitId(u), `de ${u}`])),
      ]),
    )
    expect(isDelivered(pages, 'de', { de: full }, en)).toBe(true)
    const [first] = all.units
    const less = { ...full, [first!.page]: { ...full[first!.page] } }
    delete less[first!.page]![first!.id]
    expect(isDelivered(pages, 'de', { de: less }, en)).toBe(false)
    expect(untranslated(pages, 'de', { de: less }, en).units).toEqual([first])
    // a changed English unit is untranslated again
    expect(unitId('a')).not.toBe(unitId('a '))
  })

  it('a page is described by its line, its first paragraph or what its operations do', () => {
    const head = (id: string) => {
      const page = pages.find((p) => p.id === id)!
      const ctx = { lang: 'en', s: en, translate: translator(page, 'en', {}) }
      return [pageHeadTitle(page, ctx), pageDescription(page, data, ctx)]
    }
    expect(head('contributing')).toEqual([
      'Contributing',
      'How to report a problem, build GladOffice and test a change.',
    ])
    expect(head('file-formats/gladsound')[1]).toMatch(
      /^A \.gladsound file says how a sound effect is made: [^`]*$/,
    )
    const [title, description] = head('ai-operations/text')
    expect(title).toMatch(new RegExp(` · ${en.ops}$`))
    expect(description).toContain(`${title}: `)
    const all = pages.filter((p) => p.id).map((p) => head(p.id)[1])
    expect(new Set(all).size).toBe(all.length)
  })

  it.skipIf(!built)('the built docs pass the head audit', () => {
    const { pages, errors } = auditFolders({ docs: OUT })
    expect(pages.length).toBeGreaterThan(0)
    expect(errors).toEqual([])
  })

  it('a language that is not delivered has no page, no sitemap and no hreflang', () => {
    if (!built) return
    const folders = readdirSync(OUT).filter((n) => /^[a-z]{2}(?:-[A-Z]{2})?$/.test(n))
    for (const name of folders) expect(DICTIONARIES[name], `dist-docs/${name}`).toBeDefined()
    // a dictionary is not enough: a language is delivered when every unit of the build's
    // pages is translated too (isDelivered), so an English-only build has no folder at all
    const cache = join(CACHE, 'docs.json')
    const pages = existsSync(cache)
      ? docsPages(JSON.parse(readFileSync(cache, 'utf8')) as DocsData)
      : undefined
    const unitsOf = (lang: string) => {
      const dir = join(REPO, 'apps/styles-site/src/docs/content', lang)
      if (!existsSync(dir)) return {}
      const files = readdirSync(dir).filter((f) => f.endsWith('.json'))
      return Object.fromEntries(
        files.map((f) => [f.slice(0, -5), JSON.parse(readFileSync(join(dir, f), 'utf8'))]),
      )
    }
    const delivered = pages
      ? SITE_LANGS.filter(
          (lang) =>
            lang !== 'en' &&
            isDelivered(pages, lang, { [lang]: unitsOf(lang) }, DICTIONARIES[lang]),
        )
      : folders
    expect(folders.sort()).toEqual([...delivered].sort())
    const sitemaps = readdirSync(OUT).filter((n) => n.startsWith('sitemap-docs-'))
    expect(sitemaps.sort()).toEqual(['en', ...delivered].map((l) => `sitemap-docs-${l}.xml`).sort())
    const html = readFileSync(join(OUT, 'docs', 'cli.html'), 'utf8')
    const hreflangs = [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)"/g)].map(
      (m) => m[1],
    )
    expect(hreflangs.length).toBe(delivered.length + 2)
    expect(hreflangs).toContain('en')
    expect(hreflangs).toContain('x-default')
  })

  it('every format has a minimal sample from its page, and the fixtures are there', () => {
    const list = samples(data)
    for (const id of ['glad', 'gladdoc', 'gladsheet', 'gladmusic', 'gladsound'])
      expect(list.find((s) => s.file === `hello.${id}`)?.entries?.length, id).toBeGreaterThan(0)
    expect(list.find((s) => s.file === 'hello.gladdoc')!.entries!.map((e) => e.path)).toEqual([
      'document.json',
      'text/document.gdt',
    ])
    expect(codeBlocks('`a.json`:\n\n```json\n{}\n```\n').map((b) => b.label)).toEqual(['a.json'])
    for (const s of list.filter((x) => x.source))
      expect(existsSync(join(REPO, s.source!)), s.file).toBe(true)
    if (!built) return
    for (const s of list)
      expect(statSync(join(OUT, 'docs', 'samples', s.file)).size, s.file).toBeGreaterThan(0)
  })

  it('the command help and the contract types read as the docs show them', () => {
    const info = data.cli.commands[0]!
    expect(info.usage).toEqual(['gladoffice info <file> [--password <pw>]'])
    expect(info.options).toEqual([
      { flag: '--password <pw>', text: 'password for an encrypted PDF' },
    ])
    const live = parseHelp(
      'live',
      'Usage: gladoffice live status | live tabs\n\nWork in the app.\n  live status: the running apps\n',
    )
    expect(live.usage).toEqual(['gladoffice live status', 'gladoffice live tabs'])
    expect(live.items).toEqual([{ term: 'live status', text: 'the running apps' }])
    expect(typeOf({ type: 'integer', minimum: 1, maximum: 100 })).toBe('integer 1..100')
    expect(typeOf({ type: 'integer', minimum: 0, maximum: 9007199254740991 })).toBe('integer 0..')
    expect(typeOf({ enum: ['folder', 'single'] })).toBe('"folder" | "single"')
    expect(typeOf({ type: 'array', items: { type: 'string' } })).toBe('array of string')
  })

  it('no docs page names an internal project or the former product name', () => {
    // built from parts, as apps/web/tests/site-pages.test.ts; OOXML's officeDocument is no name
    const internal = new RegExp(
      [
        'offic' + 'ed(?!ocument)',
        'one\\s*true\\s*pdf',
        'open' + 'artboard',
        'svg\\s*' + 'workshop',
      ].join('|'),
      'i',
    )
    for (const page of pages) {
      const body = renderPage(page, data, { lang: 'en', s: en, translate: (u) => u }, pages)
      expect(body.html, page.id).not.toMatch(internal)
    }
    if (!built) return
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name)
        return statSync(path).isDirectory() ? walk(path) : name.endsWith('.html') ? [path] : []
      })
    for (const file of walk(OUT)) expect(readFileSync(file, 'utf8'), file).not.toMatch(internal)
  })
})
