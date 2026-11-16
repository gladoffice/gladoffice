// SPDX-License-Identifier: Apache-2.0
// The Knowledge pages' top bar (docs/spec/knowledge-site.md, Rules › Knowledge menu).
import { execFileSync } from 'node:child_process'
import { expect, it } from 'vitest'
import { REPO } from '../src/lib/paths.mjs'

it('the Knowledge link has a menu of Apps, File formats and Conversions on Knowledge pages only', () => {
  // the bars as the build renders them: the shell's Svelte components on the server, under Bun
  const code = `
    const { knowledgeChrome, siteChrome } = await import(${JSON.stringify(`${REPO}/apps/web/config/site-pages.ts`)})
    const labels = () => { throw new Error('every language has static pages') }
    const menu = (lang) => [
      { label: 'Apps', href: '/' + lang + '/apps' },
      { label: 'File formats', href: '/' + lang + '/formats' },
      { label: 'Conversions', href: '/' + lang + '/conversions' },
    ]
    const styles = await siteChrome({ version: '1', langs: ['de'], labels, sectionName: () => 'S' })
    const knowledge = await knowledgeChrome({ version: '1', langs: ['de'], labels, sectionName: () => 'K', menu })
    console.log(JSON.stringify({ styles: styles.bars.de.topbar, knowledge: knowledge.bars.de.topbar, hub: knowledge.bars.de.hub }))`
  const out = execFileSync('bun', ['-e', code], { cwd: REPO, encoding: 'utf8', maxBuffer: 64 << 20 })
  const bars = JSON.parse(out.trim().split('\n').at(-1)!) as Record<string, string>
  for (const bar of [bars.knowledge!, bars.hub!]) {
    const group = /<span class="site-nav-group">([\s\S]*?)<\/ul><\/span>/.exec(bar)?.[1]
    expect(group).toBeDefined()
    // the hub link first, then the disclosure button, then the menu it controls
    expect(group).toMatch(/^<a href="\/de\/knowledge"[^>]*data-label="Knowledge"/)
    const button = /<button[^>]*class="site-nav-more"[^>]*>/.exec(group!)?.[0] ?? ''
    expect(button).toContain('type="button"')
    expect(button).toContain('aria-expanded="false"')
    expect(button).toContain('aria-label="Knowledge"')
    const controls = /aria-controls="([^"]+)"/.exec(button)?.[1]
    expect(group).toContain(`<ul class="site-nav-sub" id="${controls}">`)
    expect(
      [...group!.matchAll(/<li><a href="([^"]+)"[^>]*>([^<]+)<\/a><\/li>/g)].map((m) => [m[2], m[1]]),
    ).toEqual([
      ['Apps', '/de/apps'],
      ['File formats', '/de/formats'],
      ['Conversions', '/de/conversions'],
    ])
  }
  // the style site's bar (and the static pages', built the same way) has no menu
  expect(bars.styles).not.toContain('site-nav-more')
  expect(bars.styles).not.toContain('site-nav-group')
})
