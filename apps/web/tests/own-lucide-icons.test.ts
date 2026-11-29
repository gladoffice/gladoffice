// SPDX-License-Identifier: Apache-2.0
import { globSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { transformSync } from 'esbuild'
import { expect, it } from 'vitest'
import { lucideNamesIn, trimLucideBarrel } from '../config/own-lucide-icons'

const root = resolve(__dirname, '../../..')
const barrel = readFileSync(join(root, 'node_modules/lucide/dist/esm/lucide.mjs'), 'utf8')

it('collects the original names from named Lucide imports and re-exports', () => {
  expect(
    lucideNamesIn(`
    import { Other } from 'another-package'
    import {
      AlarmClockCheck as Alarm,
      Activity, /* toolbar */ type IconNode as Node,
    } from "lucide"
    import type { IconNode, SVGProps } from 'lucide'
    export { X as Close } from 'lucide'
  `),
  ).toEqual(new Set(['AlarmClockCheck', 'Activity', 'IconNode', 'SVGProps', 'X']))
})

it.each([
  "import * as all from 'lucide'",
  "import all from 'lucide'",
  "import all, { Activity } from 'lucide'",
  "import('lucide')",
  "export * from 'lucide'",
  "export * as drawings from 'lucide'",
  "import { icons as all } from 'lucide'",
  "import 'lucide'",
])('keeps the whole barrel for %s', (statement) => {
  expect(lucideNamesIn("import { X } from 'lucide'\n" + statement)).toBeNull()
})

it('ignores mentions of Lucide in text and imports from other modules', () => {
  expect(
    lucideNamesIn(`
    // import { icons } from 'lucide'
    const example = "import('lucide')"
    const library = 'lucide'
    import { X } from 'lucide/dist/esm/iconsAndAliases.mjs'
  `),
  ).toEqual(new Set())
})

it('reads named imports from Svelte scripts and keeps the barrel for a markup import', () => {
  const component = "<script lang='ts'>import { Activity } from 'lucide'</script>"
  expect(lucideNamesIn(component)).toEqual(new Set(['Activity']))
  expect(lucideNamesIn(component + "{#await import('lucide') then all}{all.X}{/await}")).toBeNull()
})

it('keeps exactly the requested icon exports in barrel order and preserves the helpers', () => {
  const trimmed = trimLucideBarrel(barrel, new Set(['X', 'AlarmClockCheck', 'Activity']))
  expect(trimmed.split('\n').filter((line) => line.includes("from './icons/"))).toEqual([
    "export { default as Activity } from './icons/activity.mjs';",
    "export { default as AlarmClockCheck } from './icons/alarm-clock-check.mjs';",
    "export { default as X } from './icons/x.mjs';",
  ])
  expect(trimmed).not.toContain('iconsAndAliases')
  expect(trimmed).toContain("import replaceElement from './replaceElement.mjs';")
  expect(trimmed).toContain("export { default as createElement } from './createElement.mjs';")
  expect(trimmed).toContain('export { createIcons };')
})

it('every owner imports only values available in the installed Lucide barrel', () => {
  const available = new Set(['createIcons', 'createElement', 'replaceElement', 'icons'])
  for (const line of barrel.split('\n').filter((line) => line.startsWith('export {')))
    for (const [, name] of line.matchAll(/\bdefault as (\w+)/g)) available.add(name!)

  const missing: string[] = []
  let valueImports = 0
  for (const file of globSync('{apps,packages}/*/src/**/*.{svelte,ts,tsx,js,jsx,mjs,mts}', {
    cwd: root,
  })) {
    const source = readFileSync(join(root, file), 'utf8')
    if (!/['"]lucide['"]/.test(source)) continue
    const scanned = lucideNamesIn(source, file)
    const script = file.endsWith('.svelte')
      ? [...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n')
      : source
    // Keep unused value imports while letting esbuild erase declaration and inline type imports.
    const { code } = transformSync(script, {
      loader: file.endsWith('x') ? 'tsx' : 'ts',
      tsconfigRaw: { compilerOptions: { verbatimModuleSyntax: true } },
    })
    for (const [, members] of code.matchAll(
      /\b(?:import|export)\s+(?:\w+,\s*)?\{([^{}]*)\}\s*from "lucide"/g,
    )) {
      for (const item of members!.split(',')) {
        const name = item.trim().split(/\s+as\s+/)[0]
        if (!name) continue
        valueImports++
        if (!available.has(name) || (scanned && !scanned.has(name)))
          missing.push(`${file}: ${name}`)
      }
    }
  }
  expect(valueImports).toBeGreaterThan(0)
  expect(missing).toEqual([])
})
