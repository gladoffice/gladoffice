// SPDX-License-Identifier: Apache-2.0
// The developer docs' pages (docs/spec/docs-site.md, Pages): each page's id, its translation
// units and its body as HTML, made from the gathered sources (lib/data.ts). A page's body takes
// a `translate` that gives a unit in the page's language; identifiers (commands, options, op
// names, parameters, JSON keys, code) are never units and stay as they are in every language.
// Pure.
import { escapeMarkup } from '@gladoffice/platform/escape'
import { DEVELOPER_SOURCES, type DocsData, type OpDomain } from './data'
import { plainText } from '../../help/lib/text'
import { SHOWN_WIDTH, textWidth } from '../../lib/meta-description'
import { OWN_FORMATS, docsPathOf, type OwnFormat } from './links'
import {
  REPOSITORY,
  codeBlocks,
  markdownUnits,
  renderMarkdown,
  section,
  sections,
  slug,
} from './markdown'
import type { DocsKey, DocsStrings } from '../i18n/strings'

/** a page of the docs */
export interface DocsPage {
  /** `''` (the home), `file-formats`, `file-formats/glad`, `cli`, `ai-operations/design`… */
  id: string
  /** the English title, a unit of its own or a UI string's key */
  title: { unit: string } | { key: DocsKey }
  /** the line under the title in lists: a UI string's key or a unit of the page */
  line?: { unit: string } | { key: DocsKey }
  /** every prose unit of the page, English, in order */
  units: string[]
}

/** what a page needs to render: its language's strings, units and link targets */
interface RenderContext {
  lang: string
  s: DocsStrings
  translate: (unit: string) => string
}

interface PageBody {
  title: string
  html: string
  toc: { id: string; text: string }[]
}

/** the README sections that are the versioning page (Versions and compatibility) */
const VERSION_SECTIONS = ['Status: compatible from Alpha on', 'Versions and extensions']
/** the CLI README sections the command line and MCP pages show */
const CLI_INSTALL = 'Install'
const CLI_RESULTS = 'Results and errors'
const MCP_CONNECT = 'MCP server'

/** the page title of an op catalogue: the app's name (a UI string) */
const DOMAIN_KEYS: Record<string, DocsKey> = {
  audio: 'opsAudio',
  design: 'opsDesign',
  docs: 'opsDocs',
  image: 'opsImage',
  music: 'opsMusic',
  pdf: 'opsPdf',
  sheets: 'opsSheets',
  slides: 'opsSlides',
  subtitles: 'opsSubtitles',
  svg: 'opsSvg',
  text: 'opsCodeText',
}
const domainKey = (domain: string): DocsKey => DOMAIN_KEYS[domain] ?? 'ops'

const README_OVERVIEW = (readme: string) =>
  sections(readme)
    .filter((s) => !VERSION_SECTIONS.includes(s.heading))
    .map((s) => s.text)
    .join('')
const README_VERSIONS = (readme: string) =>
  sections(readme)
    .filter((s) => VERSION_SECTIONS.includes(s.heading))
    .map((s) => s.text)
    .join('')

/** the media type of each own format, from the README's table */
export function mediaTypes(readme: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of readme.matchAll(/^\|[^|]+\|\s*`\.(\w+)`\s*\|\s*`([^`]+)`/gm)) out[m[1]!] = m[2]!
  return out
}

/** the plain-text guide (design check): its lines, each one unit */
const lines = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

/** Every page with its units, in the contents' order. */
export function docsPages(data: DocsData): DocsPage[] {
  const cliUnits = [
    ...markdownUnits(section(data.cli.readme, CLI_INSTALL)),
    ...markdownUnits(section(data.cli.readme, CLI_RESULTS)),
    ...data.cli.commands.flatMap((c) => [
      c.description,
      ...c.items.map((i) => i.text),
      ...c.options.map((o) => o.text),
    ]),
  ]
  const mcpUnits = [
    ...markdownUnits(section(data.cli.readme, MCP_CONNECT)),
    ...data.mcp.tools.flatMap((t) => [t.description, ...t.params.map((p) => p.description)]),
  ]
  const opUnits = (d: OpDomain) => [...d.groups.map((g) => g.summary), ...d.ops.map((o) => o.note)]
  return [
    { id: '', title: { key: 'homeTitle' }, units: [] },
    {
      id: 'file-formats',
      title: { key: 'fileFormats' },
      line: { key: 'fileFormatsText' },
      units: markdownUnits(README_OVERVIEW(data.readme)),
    },
    ...data.formats.map((f) => ({
      id: `file-formats/${f.id}`,
      title: { unit: titleUnit(f.markdown) },
      units: markdownUnits(f.markdown),
    })),
    {
      id: 'versioning',
      title: { key: 'versioning' },
      line: { key: 'versioningText' },
      units: markdownUnits(README_VERSIONS(data.readme)),
    },
    { id: 'samples', title: { key: 'samples' }, line: { key: 'samplesText' }, units: [] },
    {
      id: 'changelog',
      title: { key: 'changelog' },
      line: { key: 'changelogText' },
      units: markdownUnits(data.changelog),
    },
    { id: 'cli', title: { key: 'cli' }, line: { key: 'cliText' }, units: cliUnits },
    { id: 'mcp', title: { key: 'mcp' }, line: { key: 'mcpText' }, units: mcpUnits },
    {
      id: 'ai-operations',
      title: { key: 'ops' },
      line: { key: 'opsText' },
      units: data.ops.flatMap((d) => d.groups.map((g) => g.summary)),
    },
    ...data.ops.map((d) => ({
      id: `ai-operations/${d.domain}`,
      title: { key: domainKey(d.domain) },
      units: opUnits(d),
    })),
    {
      id: 'ai-guide',
      title: { key: 'aiGuide' },
      line: { key: 'aiGuideText' },
      units: markdownUnits(data.guide.agents),
    },
    {
      id: 'ai-guide/design',
      title: { key: 'designGuide' },
      units: markdownUnits(data.guide.design),
    },
    { id: 'ai-guide/check', title: { key: 'designCheck' }, units: lines(data.guide.check) },
    ...Object.entries(data.developers).map(([id, markdown]) => {
      const units = markdownUnits(markdown)
      return { id, title: { unit: titleUnit(markdown) }, line: { unit: units[1]! }, units }
    }),
  ].map((p) => ({ ...p, units: [...new Set(p.units.filter(Boolean))] })) as DocsPage[]
}

/** a source's level-1 heading, the unit as written (`# Architecture`) */
const titleUnit = (markdown: string) => /^# .+$/m.exec(markdown)?.[0].trim() ?? ''

const textOf = (text: DocsPage['title'], ctx: RenderContext) =>
  'key' in text ? ctx.s[text.key] : ctx.translate(text.unit).replace(/^# /, '').replaceAll('`', '')
/** The title of a page in a language. */
export const pageTitle = (page: DocsPage, ctx: RenderContext) => textOf(page.title, ctx)
/** The line under a page's title in a language. */
export const pageLine = (page: DocsPage, ctx: RenderContext) => page.line && textOf(page.line, ctx)

/** An op catalogue's page is titled with its app alone: its section tells it from the app. */
export function pageHeadTitle(page: DocsPage, ctx: RenderContext): string {
  const title = pageTitle(page, ctx)
  return page.id.startsWith('ai-operations/') ? `${title} · ${ctx.s.ops}` : title
}

/**
 * What a page is about, for search engines: its line in lists, else its own first paragraph;
 * an op catalogue's, what its groups of operations do.
 */
export function pageDescription(page: DocsPage, data: DocsData, ctx: RenderContext): string {
  const line = pageLine(page, ctx)
  if (line) return plainText(line)
  const ops = data.ops.find((d) => page.id === `ai-operations/${d.domain}`)
  if (ops)
    return ops.groups
      .map((g) => ctx.translate(g.summary))
      .reduce(
        (text, summary, i) => {
          const more = `${text}${i ? '; ' : ': '}${summary}`
          return i && textWidth(more) > SHOWN_WIDTH ? text : more
        },
        pageHeadTitle(page, ctx),
      )
  const first = page.units.find((unit) => !unit.startsWith('#')) ?? ''
  return plainText(ctx.translate(first)).replace(/\s+/g, ' ')
}

/**
 * A link target of a source at `from` (a repository path) as a docs address in `lang`: the
 * sources that are docs pages link to their pages, gladoffice.com to its own path, another
 * repository file to GitHub, another site as it is, in a new tab.
 */
export function linkFor(from: string, lang: string) {
  return (href: string): { href: string; external: boolean } => {
    if (href.startsWith('#') || href.startsWith('/')) return { href, external: false }
    const absolute = /^https?:\/\//.test(href)
    if (absolute) {
      const url = new URL(href)
      if (url.hostname !== 'gladoffice.com') return { href, external: true }
      const own = /^\/docs\/(.+)$/.exec(url.pathname)?.[1]
      return { href: `${own ? docsPathOf(own, lang) : url.pathname}${url.hash}`, external: false }
    }
    if (/^mailto:/.test(href)) return { href, external: false }
    const [pathPart, hash = ''] = href.split('#')
    const dir = from.split('/').slice(0, -1)
    for (const part of pathPart!.split('/'))
      if (part === '..') dir.pop()
      else if (part !== '.') dir.push(part)
    const path = dir.join('/')
    const anchor = hash ? `#${hash}` : ''
    const page = DOC_SOURCES[path]
    if (page !== undefined) return { href: `${docsPathOf(page, lang)}${anchor}`, external: false }
    return { href: `${REPOSITORY}${path}${anchor}`, external: true }
  }
}

/** the repository sources that are docs pages, by path */
const DOC_SOURCES: Record<string, string> = {
  'docs/format/README.md': 'file-formats',
  'docs/format/CHANGELOG.md': 'changelog',
  ...Object.fromEntries(OWN_FORMATS.map((id) => [`docs/format/${id}.md`, `file-formats/${id}`])),
  'packages/cli/README.md': 'cli',
  'apps/web/public/agents.md': 'ai-guide',
  ...Object.fromEntries(Object.entries(DEVELOPER_SOURCES).map(([id, path]) => [path, id])),
}

const md = (markdown: string, from: string, ctx: RenderContext, shift = 0) =>
  renderMarkdown(markdown, ctx.translate, linkFor(from, ctx.lang), { shift })

const code = (text: string) => `<code>${escapeMarkup(text)}</code>`
const para = (text: string) => `<p>${inline(text)}</p>`
/** a plain unit's text as HTML: escaped, with its `code` spans */
const inline = (text: string) =>
  escapeMarkup(text).replace(/`([^`]+)`/g, (_, c: string) => `<code>${c}</code>`)

/** a table of rows of HTML cells, the first row the head */
const table = (head: string[], rows: string[][], className = '') =>
  `<div class="tbl-wrap"><table${className ? ` class="${className}"` : ''}><thead><tr>${head
    .map((h) => `<th scope="col">${escapeMarkup(h)}</th>`)
    .join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`)
    .join('')}</tbody></table></div>`

/** the published JSON Schema of a format, current and pinned */
const schemaLinks = (id: OwnFormat, v: { major: number; minor: number }, s: DocsStrings) =>
  `<a href="/schema/${id}.json">${code(`${id}.json`)}</a> · <a href="/schema/${id}-${v.major}.${v.minor}.json">${escapeMarkup(
    s.pinnedSchema.replace('{version}', `${v.major}.${v.minor}`),
  )}</a>`

/** the versions table: each format, the version GladOffice reads and writes, its schemas */
function versionTable(data: DocsData, ctx: RenderContext) {
  return table(
    [ctx.s.formatColumn, ctx.s.versionColumn, ctx.s.schemaColumn],
    data.formats.map((f) => [
      `<a href="${docsPathOf(`file-formats/${f.id}`, ctx.lang)}">${code(`.${f.id}`)}</a>`,
      code(`${f.version.major}.${f.version.minor}`),
      schemaLinks(f.id, f.version, ctx.s),
    ]),
  )
}

/** A sample file: a minimal example from a format's page, or a fixture of the repository. */
interface Sample {
  file: string
  format: OwnFormat
  kind: 'minimal' | 'fixture'
  /** a minimal example's entries; a ZIP package when there is more than one */
  entries?: { path: string; text: string }[]
  /** a fixture's repository path */
  source?: string
}

/** the fixtures offered as larger examples, as the repository holds them */
const SAMPLE_FIXTURES: Sample[] = [
  {
    file: 'photo.glad',
    format: 'glad',
    kind: 'fixture',
    source: 'e2e/web/fixtures/glad/photo.glad',
  },
  {
    file: 'morning-light.gladmusic',
    format: 'gladmusic',
    kind: 'fixture',
    source: 'fixtures/music/morning-light.gladmusic',
  },
]

/** The samples: each format's "A minimal file" as a file, then the fixtures. */
export function samples(data: DocsData): Sample[] {
  const minimal = data.formats.map((f): Sample => {
    const entries = codeBlocks(section(f.markdown, 'A minimal file')).map((block) => ({
      path: block.label || `hello.${f.id}`,
      text: `${block.text}\n`,
    }))
    return { file: `hello.${f.id}`, format: f.id, kind: 'minimal', entries }
  })
  return [...minimal, ...SAMPLE_FIXTURES]
}

/** the address a sample is downloaded from */
const samplePath = (file: string) => `/docs/samples/${file}`

/** A page's body in a language. */
export function renderPage(
  page: DocsPage,
  data: DocsData,
  ctx: RenderContext,
  pages: DocsPage[],
): PageBody {
  const title = pageTitle(page, ctx)
  const { s } = ctx
  const list = (ids: DocsPage[]) =>
    `<ul class="doc-cards">${ids
      .map(
        (p) =>
          `<li><a href="${docsPathOf(p.id, ctx.lang)}"><b>${escapeMarkup(pageTitle(p, ctx))}</b>${
            p.line ? `<span>${escapeMarkup(pageLine(p, ctx)!)}</span>` : ''
          }</a></li>`,
      )
      .join('')}</ul>`
  switch (true) {
    case page.id in data.developers: {
      const r = md(data.developers[page.id]!, DEVELOPER_SOURCES[page.id]!, ctx)
      return { title: r.title || title, html: r.html, toc: r.toc }
    }
    case page.id === '': {
      const top = pages.filter((p) => p.id && !p.id.includes('/'))
      return { title, html: `<p class="lead">${escapeMarkup(s.homeLead)}</p>${list(top)}`, toc: [] }
    }
    case page.id === 'file-formats': {
      const r = md(README_OVERVIEW(data.readme), 'docs/format/README.md', ctx, 0)
      const formats = pages.filter((p) => p.id.startsWith('file-formats/'))
      return {
        title,
        html: `${list(formats)}${versionTable(data, ctx)}${r.html}`,
        toc: r.toc,
      }
    }
    case page.id.startsWith('file-formats/'): {
      const f = data.formats.find((x) => `file-formats/${x.id}` === page.id)!
      const r = md(f.markdown, `docs/format/${f.id}.md`, ctx)
      const facts = `<p class="facts">${escapeMarkup(s.currentVersion)}: ${code(
        `${f.version.major}.${f.version.minor}`,
      )} · ${escapeMarkup(s.jsonSchema)}: ${schemaLinks(f.id, f.version, s)}</p>`
      return { title: r.title || title, html: facts + r.html, toc: r.toc }
    }
    case page.id === 'versioning': {
      const r = md(README_VERSIONS(data.readme), 'docs/format/README.md', ctx)
      return { title, html: versionTable(data, ctx) + r.html, toc: r.toc }
    }
    case page.id === 'samples': {
      const types = mediaTypes(data.readme)
      const rows = samples(data).map((x) => [
        `<a href="${samplePath(x.file)}" download>${code(x.file)}</a>`,
        `<a href="${docsPathOf(`file-formats/${x.format}`, ctx.lang)}">${code(`.${x.format}`)}</a>`,
        code(types[x.format] ?? ''),
        escapeMarkup(x.kind === 'minimal' ? s.sampleKindMinimal : s.sampleKindFixture),
      ])
      return {
        title,
        html: `<p class="lead">${escapeMarkup(s.samplesText)}</p>${table(
          [s.sampleColumn, s.formatColumn, s.mediaTypeColumn, s.descriptionColumn],
          rows,
        )}`,
        toc: [],
      }
    }
    case page.id === 'changelog': {
      const r = md(data.changelog, 'docs/format/CHANGELOG.md', ctx)
      return { title, html: r.html, toc: r.toc }
    }
    case page.id === 'cli':
      return cliPage(data, ctx, title)
    case page.id === 'mcp':
      return mcpPage(data, ctx, title)
    case page.id === 'ai-operations': {
      const html = data.ops
        .map(
          (d) =>
            `<h2 id="${d.domain}"><a href="${docsPathOf(`ai-operations/${d.domain}`, ctx.lang)}">${escapeMarkup(
              s[domainKey(d.domain)],
            )}</a></h2><dl class="defs">${d.groups
              .map((g) => `<dt>${code(g.name)}</dt><dd>${inline(ctx.translate(g.summary))}</dd>`)
              .join('')}</dl>`,
        )
        .join('')
      return {
        title,
        html: `<p class="lead">${escapeMarkup(s.opsText)}</p>${html}`,
        toc: data.ops.map((d) => ({ id: d.domain, text: s[domainKey(d.domain)] })),
      }
    }
    case page.id.startsWith('ai-operations/'):
      return opsPage(
        data.ops.find((d) => `ai-operations/${d.domain}` === page.id)!,
        ctx,
        title,
      )
    case page.id === 'ai-guide': {
      const r = md(data.guide.agents, 'apps/web/public/agents.md', ctx)
      const more = pages.filter((p) => p.id.startsWith('ai-guide/'))
      return { title, html: r.html + list(more), toc: r.toc }
    }
    case page.id === 'ai-guide/design': {
      // its headings are the third level of the skill it comes from
      const r = md(data.guide.design, 'packages/cli/README.md', ctx, -1)
      return { title, html: r.html, toc: r.toc }
    }
    case page.id === 'ai-guide/check': {
      const [first = '', ...rest] = lines(data.guide.check)
      const items = rest.map((l) => {
        const m = /^([\w-]+): (.*)$/.exec(l)
        const text = ctx.translate(l)
        const t = m && text.startsWith(`${m[1]}: `) ? text.slice(m[1]!.length + 2) : text
        return m ? `<dt>${code(m[1]!)}</dt><dd>${inline(t)}</dd>` : `<dd>${inline(text)}</dd>`
      })
      return {
        title,
        html: `${para(ctx.translate(first))}<dl class="defs">${items.join('')}</dl>`,
        toc: [],
      }
    }
  }
  return { title, html: '', toc: [] }
}

/** the command line: install, every command with its usage and options, results and errors */
function cliPage(data: DocsData, ctx: RenderContext, title: string): PageBody {
  const { s } = ctx
  const install = md(section(data.cli.readme, CLI_INSTALL), 'packages/cli/README.md', ctx)
  const results = md(section(data.cli.readme, CLI_RESULTS), 'packages/cli/README.md', ctx, -1)
  const commands = data.cli.commands
    .map((c) => {
      const id = `cmd-${slug(c.name)}`
      const items = c.items.length
        ? `<dl class="defs">${c.items.map((i) => `<dt>${code(i.term)}</dt><dd>${inline(ctx.translate(i.text))}</dd>`).join('')}</dl>`
        : ''
      const options = c.options.length
        ? `<h4>${escapeMarkup(s.options)}</h4>${table(
            [s.nameColumn, s.descriptionColumn],
            c.options.map((o) => [code(o.flag), inline(ctx.translate(o.text))]),
          )}`
        : ''
      return `<section class="ref" aria-labelledby="${id}"><h3 id="${id}">${code(c.name)}</h3>${para(
        ctx.translate(c.description),
      )}${items}<pre><code>${c.usage.map(escapeMarkup).join('\n')}</code></pre>${options}</section>`
    })
    .join('')
  return {
    title,
    html: `<p class="lead">${code(data.cli.version)}</p>${install.html}<h2 id="commands">${escapeMarkup(
      s.commands,
    )}</h2>${commands}<h2 id="results">${escapeMarkup(s.results)}</h2>${results.html}`,
    toc: [...install.toc, { id: 'commands', text: s.commands }, { id: 'results', text: s.results }],
  }
}

/** the MCP server: connecting it, the result envelope and errors, then every tool */
function mcpPage(data: DocsData, ctx: RenderContext, title: string): PageBody {
  const { s } = ctx
  const connect = md(section(data.cli.readme, MCP_CONNECT), 'packages/cli/README.md', ctx)
  const errors = table(
    [s.nameColumn, s.exitCodeColumn],
    data.mcp.errors.map((e) => [code(e.code), code(String(e.exitCode))]),
  )
  const tools = data.mcp.tools
    .map((t) => {
      const id = `tool-${slug(t.name)}`
      const params = t.params.length
        ? table(
            [s.nameColumn, s.typeColumn, s.requiredColumn, s.descriptionColumn],
            t.params.map((p) => [
              code(p.name),
              code(p.type),
              p.required ? escapeMarkup(s.required) : '',
              inline(ctx.translate(p.description)),
            ]),
          )
        : `<p>${escapeMarkup(s.noParameters)}</p>`
      return `<section class="ref" aria-labelledby="${id}"><h3 id="${id}">${code(t.name)}</h3>${para(
        ctx.translate(t.description),
      )}<p class="note">${escapeMarkup(t.readOnly ? s.readOnly : s.writes)}</p><h4>${escapeMarkup(
        s.parameters,
      )}</h4>${params}</section>`
    })
    .join('')
  return {
    title,
    html: `${connect.html}<h2 id="results">${escapeMarkup(s.results)}</h2>${para(
      s.resultEnvelope,
    )}<h3 id="errors">${escapeMarkup(s.errors)}</h3>${errors}<h2 id="tools">${escapeMarkup(
      s.tools,
    )}</h2>${tools}`,
    toc: [...connect.toc, { id: 'results', text: s.results }, { id: 'tools', text: s.tools }],
  }
}

/** an editor's op catalogue: its groups, each op with its fields' signature, note and examples */
function opsPage(domain: OpDomain, ctx: RenderContext, title: string): PageBody {
  const { s } = ctx
  const html = domain.groups
    .map((g) => {
      const ops = domain.ops
        .filter((o) => o.group === g.name)
        .map((o) => {
          const id = `op-${slug(o.op)}`
          const examples = o.examples.length
            ? `<h4>${escapeMarkup(s.examples)}</h4><pre><code>${o.examples.map(escapeMarkup).join('\n')}</code></pre>`
            : ''
          return `<section class="ref" aria-labelledby="${id}"><h3 id="${id}">${code(o.op)}</h3>${
            o.note ? para(ctx.translate(o.note)) : ''
          }<pre><code>${escapeMarkup(`${o.op} ${o.signature}`)}</code></pre>${examples}</section>`
        })
        .join('')
      return `<h2 id="group-${slug(g.name)}">${code(g.name)}</h2>${para(ctx.translate(g.summary))}${ops}`
    })
    .join('')
  return {
    title,
    html,
    toc: domain.groups.map((g) => ({ id: `group-${slug(g.name)}`, text: g.name })),
  }
}
