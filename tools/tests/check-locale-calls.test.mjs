// SPDX-License-Identifier: Apache-2.0
// Calls that take the computer's locale (docs/spec/quality.md, Code: The computer's locale).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { check, refused } from '../check-locale-calls.mjs'

test("a call that takes the computer's locale is refused", () => {
  for (const line of [
    'date.toLocaleDateString()',
    "date.toLocaleTimeString(undefined, { hour: '2-digit' })",
    'count.toLocaleString()',
    'new Intl.DateTimeFormat(undefined, { dateStyle: "short" })',
    'const collator = new Intl.Collator()',
    'rows.sort((a, b) => a.localeCompare(b))',
    'a.name.localeCompare(name(b, 1))',
    "a.localeCompare(\n  b,\n  undefined,\n  { sensitivity: 'base' },\n)",
    '<span>{date.toLocaleDateString()}</span>',
    'date?.toLocaleDateString?.()',
    'a.localeCompare(b, null)',
    'count.toLocaleString(void 0)',
    'new Intl.NumberFormat([], { style: "percent" })',
  ])
    assert.deepEqual(refused(`\n${line}`), [2], line)
})

test("a named locale and the computer's time zone are fine", () => {
  for (const line of [
    'date.toLocaleDateString(lang)',
    "a.localeCompare(b, 'en')",
    'a.localeCompare(name(b, 1), lang)',
    'new Intl.NumberFormat(lang).format(n)',
    'Intl.DateTimeFormat().resolvedOptions().timeZone',
    "<span>{count.toLocaleString(lang)}</span> it isn't code",
  ])
    assert.deepEqual(refused(line), [], line)
})

test('only shipped sources are read', () => {
  const files = [
    'apps/docs/src/a.ts',
    'apps/docs/tests/a.ts',
    'packages/ui/src/b.test.ts',
    'apps/desktop/electron/d.ts',
    'apps/styles-site/src/components/E.astro',
    'tools/c.mjs',
  ]
  assert.deepEqual(
    check(files, () => 'a.localeCompare(b)'),
    [
      'apps/docs/src/a.ts:1',
      'apps/desktop/electron/d.ts:1',
      'apps/styles-site/src/components/E.astro:1',
    ],
  )
})
