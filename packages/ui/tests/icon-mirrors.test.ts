// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/shell.md, UI consistency, Right to left.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushSync, mount, unmount } from 'svelte'
import { expect, it } from 'vitest'
import Icon from '../src/svelte/Icon.svelte'

it('an icon that points on is turned round right to left', async () => {
  const icon = [['path', { d: 'm9 18 6-6-6-6' }]] as const
  const on = mount(Icon, { target: document.body, props: { icon, mirrors: true, class: 'caret' } })
  const plain = mount(Icon, { target: document.body, props: { icon } })
  flushSync()
  const [first, second] = document.querySelectorAll('svg')
  expect(first!.matches('.caret.mirrors')).toBe(true)
  expect(second!.matches('.mirrors')).toBe(false)
  const source = readFileSync(resolve(__dirname, '../src/svelte/Icon.svelte'), 'utf8')
  expect(source).toMatch(/\.mirrors:dir\(rtl\) \{\s*scale: -1 1;/)
  await unmount(on)
  await unmount(plain)
})
