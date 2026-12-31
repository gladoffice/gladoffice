// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, Interface motion. The lists are what the interface does today: an entry
// leaves when its motion is changed, and a new one needs a reason in the spec.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { parseCss } from 'svelte/compiler'
import { expect, it } from 'vitest'

const root = new URL('../../../', import.meta.url)

/** what takes longer than a change of state may: a decoration, a call for attention, a slow preview */
const LONG = [
  'apps/docs/src/renderer/password-form.css pwd-shake',
  'apps/docs/src/renderer/styles.css comment-flash',
  'apps/styles-site/src/help/styles/help.css deal',
  'apps/web/src/home.css .card-templates',
  'apps/web/src/home.css card-templates-ring',
  'apps/web/src/panels.css :root.home-motion::view-transition-group(*), :root.home-motion::view-transition-old(*), :root.home-motion::view-transition-new(*)',
  'apps/web/src/site-footer.css gladoffice-smile-draw',
  'apps/web/src/styles.css home-folder-open',
  'apps/web/src/topbar.css gladoffice-smile-draw',
  'packages/artboard/src/components/dialogs/AudienceSlide.svelte .fullscreen-hint, .open-presenter',
  'packages/artboard/src/gallery/TemplateCard.svelte .card-scroll',
  'packages/ui/src/spotlight.css gladoffice-spotlight-pulse',
]

/** the curves beside the token's: settle out, overshoot (the header's menus), pulse, draw */
const CURVES = [
  'cubic-bezier(0, 0, 0.2, 1)',
  'cubic-bezier(0.2, 0, 0, 1)',
  'cubic-bezier(0.2, 0.8, 0.2, 1)',
  'cubic-bezier(0.22, 1, 0.36, 1)',
  'cubic-bezier(0.24, 0.22, 0.015, 1.56)',
  'cubic-bezier(0.3, 0.7, 0.3, 1)',
  'cubic-bezier(0.4, 0, 0.6, 1)',
]

interface Motion {
  file: string
  selector: string
  media: string
  property: string
  value: string
}

const motions: Motion[] = []
const files = execFileSync(
  'git',
  ['ls-files', 'apps/*.css', 'apps/*.svelte', 'packages/*.css', 'packages/*.svelte'],
  { cwd: root, encoding: 'utf8' },
)
for (const file of files.trim().split('\n')) {
  if (/(^|\/)(tests?|fixtures|vendor|public)\//.test(file)) continue
  const text = readFileSync(new URL(file, root), 'utf8')
  // a component's own style block starts its line; one inside a string or a snippet does not
  const css = file.endsWith('.css') ? text : text.match(/^<style[^>]*>\n([\s\S]*?)^<\/style>/m)?.[1]
  if (!css || !/transition|animation/.test(css)) continue
  const source = css.replace(/\s+/g, ' ')
  const walk = (
    nodes: ReturnType<typeof parseCss>['children'],
    selector: string,
    media: string,
  ) => {
    for (const node of nodes as any[]) {
      if (node.type === 'Declaration') {
        if (/^(transition|animation)(-|$)/.test(node.property))
          motions.push({ file, selector, media, property: node.property, value: node.value })
      } else if (node.type === 'Rule') {
        const own = source.slice(node.prelude.start, node.prelude.end).trim()
        walk(node.block.children, `${selector} ${own}`.trim(), media)
      } else if (node.block && !node.name.endsWith('keyframes')) {
        walk(node.block.children, selector, `${media} ${node.prelude}`)
      }
    }
  }
  walk(parseCss(source).children, '', '')
}

/** the times of a value in ms */
const times = (value: string) =>
  [...value.matchAll(/(?<![\w.-])(\d*\.?\d+)(ms|s)\b/g)].map(
    ([, n, unit]) => Number(n) * (unit === 's' ? 1000 : 1),
  )
const animationName = (value: string) => value.trim().split(/\s/)[0]!
const listed = (found: Motion[], name: (m: Motion) => string) =>
  [...new Set(found.map((m) => `${m.file} ${name(m)}`))].sort()

it('a change of state takes at most 300 ms, but for the listed ones', () => {
  expect(motions.length).toBeGreaterThan(200)
  const long = motions.filter(
    (m) =>
      m.file !== 'packages/ui/src/icon-motion.css' &&
      !/\binfinite\b/.test(m.value) &&
      !/prefers-reduced-motion: reduce/.test(m.media) &&
      times(m.value).some((time) => time > 300),
  )
  expect(
    listed(long, (m) => (m.property === 'animation' ? animationName(m.value) : m.selector)),
  ).toEqual([...LONG].sort())
})

it('a motion uses the token curve, a keyword or a listed curve', () => {
  const curves = motions.flatMap((m) => m.value.match(/(?:cubic-bezier|linear)\([^)]*\)/g) ?? [])
  const token = 'cubic-bezier(0.4, 0, 0.2, 1)'
  expect(readFileSync(new URL('packages/ui/src/tokens.css', root), 'utf8')).toContain(
    `--transition-fast: 150ms ${token};`,
  )
  expect([...new Set(curves)].sort()).toEqual([...CURVES, token].sort())
})

it('reduced motion holds the interface of the shell and of every editor frame in one rule', () => {
  const still =
    ":root:is([data-motion='reduced'], [data-motion='off']) :not(#reduced-motion, svg *)"
  const rule = motions.filter((m) => m.file === 'packages/ui/src/reduced-motion.css')
  expect(rule.map((m) => `${m.property}: ${m.value}`)).toEqual([
    'transition: none',
    'animation: var(--reduced-animation, none)',
  ])
  expect(rule[0]!.selector).toBe(`${still}, ${still}::before, ${still}::after`)
  for (const page of ['apps/web/src/main.ts', 'apps/web/src/editor-runtime.ts'])
    expect(readFileSync(new URL(page, root), 'utf8'), page).toContain(
      "import '@gladoffice/ui/reduced-motion.css'",
    )
  // what would win over it
  const wins = motions.filter((m) => m.value.includes('!important'))
  expect(wins.filter((m) => !m.file.startsWith('apps/styles-site/'))).toEqual([])
})
