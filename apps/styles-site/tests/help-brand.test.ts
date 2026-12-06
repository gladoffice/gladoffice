// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, Brand wordmark: the Help intro line's string (moved from
// apps/web/tests/wordmark.test.ts, so the app's tests need no style-site package).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { BRAND_TOKEN } from '@gladoffice/web/src/wordmark'
import { helpStrings } from '../src/help/i18n/strings'
import { LANGS } from '../src/help/lib/content'
import { REPO } from '../src/lib/paths.mjs'

it('the Help intro keeps the {brand} placeholder in every language', () => {
  for (const lang of LANGS) {
    const text = helpStrings(lang).introLead
    expect(text.split(BRAND_TOKEN).length - 1, lang).toBe(1)
    expect(text, lang).not.toContain('GladOffice')
  }
})

// docs/spec/help-site.md, Rules › The GladOffice intro (owner, 2026-11-17)
it("the intro's logo and name are one link to home with the shared smile hook", async () => {
  const { gladofficeMark } = await import('@gladoffice/web/src/logo')
  // the top bar logo's own ring and smile, so the shared rule redraws it
  expect(gladofficeMark).toContain('class="gladoffice-logo-ring"')
  expect(gladofficeMark).toMatch(/<path class="gladoffice-logo-smile" [^>]*pathLength="1"/)
  const source = readFileSync(
    join(REPO, 'apps/styles-site/src/help/components/GladLine.astro'),
    'utf8',
  )
  expect(source).toContain('gladofficeMark')
  // the built pages, when a build is there: every language, RTL ones included
  const out = join(REPO, 'dist-help')
  if (!existsSync(out)) return
  for (const lang of LANGS) {
    const file = join(out, lang === 'en' ? '' : lang, 'help.html')
    if (!existsSync(file)) continue
    const html = readFileSync(file, 'utf8')
    const line = /<p class="glad-line">([\s\S]*?)<\/p>/.exec(html)?.[1]
    expect(line, lang).toBeDefined()
    const link = /<a class="glad-brand gladoffice-logo-link" href="\/">([\s\S]*?)<\/a>/.exec(line!)
    expect(link, lang).not.toBeNull()
    expect(link![1], lang).toContain('class="gladoffice-logo-smile"')
    expect(link![1], lang).toContain('class="gladoffice-wordmark"')
    // the rest of the sentence is plain text after the link
    const rest = line!.slice(line!.indexOf('</a>') + 4)
    expect(rest, lang).not.toContain('<a')
    expect(rest.trim().length, lang).toBeGreaterThan(0)
  }
})

it('the shared smile rule plays on hover and keyboard focus and stops for reduced motion', () => {
  const css = readFileSync(join(REPO, 'apps/web/src/topbar.css'), 'utf8')
  const hook = '.gladoffice-logo-link:is(:hover, :focus-visible) .gladoffice-logo-smile'
  expect(css.split(hook).length - 1).toBe(2)
  // topbar.css has several reduced-motion blocks; one of them stops the smile
  const reducedBlocks = css
    .split('@media (prefers-reduced-motion: reduce)')
    .slice(1)
    .map((block) => block.slice(0, block.indexOf('}\n}')))
  expect(reducedBlocks.some((block) => block.includes(hook))).toBe(true)
  // the intro adds no copy of the animation (AGENTS.md, Search before you write a helper)
  const intro = readFileSync(join(REPO, 'apps/styles-site/src/help/styles/intro.css'), 'utf8')
  expect(intro).not.toContain('gladoffice-smile-draw')
})
