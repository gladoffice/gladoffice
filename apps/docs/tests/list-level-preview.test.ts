// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import type { CustomNumberingLevel } from '@gladoffice/docx-engine'
import ListLevelPreview from '../src/web-svelte/ListLevelPreview.svelte'

const cleanups: (() => void)[] = []
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

it('the list preview quotes a bullet font whose name needs quoting', () => {
  const target = document.body.appendChild(document.createElement('div'))
  const level = { numFmt: 'bullet', lvlText: '', font: 'Wingdings 2' }
  const component = flushSync(() =>
    mount(ListLevelPreview, {
      target,
      props: { levels: [level as CustomNumberingLevel], lang: 'en', count: 1 },
    }),
  )
  cleanups.push(() => {
    void unmount(component)
    target.remove()
  })
  const marker = target.querySelector<HTMLElement>('.list-dialog-preview-marker')!
  expect(marker.style.fontFamily).toMatch(/^["']Wingdings 2["']/)
})
