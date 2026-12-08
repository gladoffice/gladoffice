// SPDX-License-Identifier: Apache-2.0
// The Help pages' top bar (docs/spec/help-site.md, Rules › Help menu) and their interface
// strings in every language (Languages).
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { SITE_DICTIONARIES } from '@gladoffice/web/site'
import en from '../src/help/i18n/en'
import { DICTIONARIES } from '../src/help/i18n/strings'
import { linkTargets } from '../src/help/lib/text'
import { REPO } from '../src/lib/paths.mjs'
import { SITE_LANGS } from '../src/lib/types'

it('the Help link has a menu of Apps, File formats and Conversions on Help pages only', () => {
  // the bars as the build renders them: the shell's Svelte components on the server, under Bun
  const code = `
    const { sectionChrome, siteChrome } = await import(${JSON.stringify(`${REPO}/apps/web/config/site-pages.ts`)})
    const labels = () => { throw new Error('every language has static pages') }
    const menu = (lang) => [
      { label: 'Apps', href: '/' + lang + '/help/apps' },
      { label: 'File formats', href: '/' + lang + '/help/formats' },
      { label: 'Conversions', href: '/' + lang + '/help/conversions' },
    ]
    const styles = await siteChrome({ version: '1', langs: ['de'], labels, sectionName: () => 'S' })
    const help = await sectionChrome({ section: 'help', version: '1', langs: ['de'], labels, sectionName: () => 'H', menu })
    const docs = await sectionChrome({ section: 'docs', version: '1', langs: ['de'], labels, sectionName: () => 'D' })
    console.log(JSON.stringify({ styles: styles.bars.de.topbar, help: help.bars.de.topbar, hub: help.bars.de.hub, docs: docs.bars.de.topbar }))`
  const out = execFileSync('bun', ['-e', code], {
    cwd: REPO,
    encoding: 'utf8',
    maxBuffer: 64 << 20,
  })
  const bars = JSON.parse(out.trim().split('\n').at(-1)!) as Record<string, string>
  // the link's label is the static pages' own German string (docs/spec/styles-site.md, Labels)
  const helpLabel = SITE_DICTIONARIES.de!.navHelp
  for (const bar of [bars.help!, bars.hub!]) {
    const group = /<span class="site-nav-group">([\s\S]*?)<\/ul><\/span>/.exec(bar)?.[1]
    expect(group).toBeDefined()
    // the hub link first, then the disclosure button, then the menu it controls
    expect(group).toMatch(/^<a href="\/de\/help"/)
    expect(/^<a [^>]*>/.exec(group!)?.[0]).toContain(`data-label="${helpLabel}"`)
    const button = /<button[^>]*class="site-nav-more"[^>]*>/.exec(group!)?.[0] ?? ''
    expect(button).toContain('type="button"')
    expect(button).toContain('aria-expanded="false"')
    expect(button).toContain(`aria-label="${helpLabel}"`)
    const controls = /aria-controls="([^"]+)"/.exec(button)?.[1]
    expect(group).toContain(`<ul class="site-nav-sub" id="${controls}">`)
    expect(
      [...group!.matchAll(/<li><a href="([^"]+)"[^>]*>([^<]+)<\/a><\/li>/g)].map((m) => [
        m[2],
        m[1],
      ]),
    ).toEqual([
      ['Apps', '/de/help/apps'],
      ['File formats', '/de/help/formats'],
      ['Conversions', '/de/help/conversions'],
    ])
  }
  // the style site's bar (and the static pages', built the same way) and the docs' have no menu
  for (const bar of [bars.styles!, bars.docs!]) {
    expect(bar).not.toContain('site-nav-more')
    expect(bar).not.toContain('site-nav-group')
  }
  // on a docs page: "/ Docs" to the docs' home, the Docs link current (German label)
  expect(bars.docs).toMatch(/class="brand brand-section" href="\/docs"/)
  expect(bars.docs).toContain(`data-label="${SITE_DICTIONARIES.de!.navDocs}" aria-current="page"`)
  // the top-right icons move on hover as in the app (docs/spec/shell.md, Icon hover motion)
  for (const bar of Object.values(bars)) {
    for (const motion of ['language', 'sun', 'moon'])
      expect(bar).toContain(`data-icon-motion="${motion}"`)
    expect(bar).not.toContain('data-icon-motion="github"')
  }
})

it('the style, Help and docs pages load the icon motion stylesheet', () => {
  for (const layout of [
    'src/layouts/Page.astro',
    'src/help/layouts/HelpPage.astro',
    'src/docs/layouts/DocsPage.astro',
  ])
    expect(readFileSync(join(REPO, 'apps/styles-site', layout), 'utf8'), layout).toContain(
      "import '@gladoffice/ui/icon-motion.css'",
    )
})

it("every language has the Help interface strings, with English's placeholders and marks", () => {
  /** what a translation keeps: the placeholders, the bold and code marks and the link targets */
  const marks = (text: string) => ({
    placeholders: [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort(),
    bold: text.split('**').length - 1,
    code: text.split('`').length - 1,
    links: linkTargets(text),
  })
  const missing: string[] = []
  for (const lang of SITE_LANGS) {
    if (lang === 'en') continue
    const dictionary = DICTIONARIES[lang]
    if (!dictionary) {
      missing.push(lang)
      continue
    }
    expect(Object.keys(dictionary).sort(), lang).toEqual(Object.keys(en).sort())
    for (const [key, text] of Object.entries(en))
      expect(marks(dictionary[key as keyof typeof en]!), `${lang} ${key}`).toEqual(marks(text))
  }
  expect(missing, 'languages without src/help/i18n/<lang>.ts').toEqual([])
})
