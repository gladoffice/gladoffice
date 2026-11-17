// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A native SVG asset's swatches in the context toolbar (docs/spec/svg-asset-library.md, 11).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { assetElements } from '../../media/svg-asset-native'
import type { GroupElement } from '../../types'
import { createDocument, createShape } from '../../utils/factory'
import ContextToolbar from './ContextToolbar.svelte'

const CRATE = readFileSync(
  resolve(process.cwd(), 'src/media/fixtures/objects-crate-shaded-game.svg'),
  'utf8',
)

afterEach(() => document.body.replaceChildren())

it('the asset group or a shape inside it shows its swatches once loaded; anything else does not', async () => {
  editor.loadDoc(createDocument({ width: 1000, height: 800 }))
  const group = assetElements(CRATE, { width: 1000 }).group
  const other = createShape()
  editor.addElements([group, other])
  const ball = (group.children[1] as GroupElement).children[1]!
  const bar = render(ContextToolbar)
  const swatches = () => bar.container.querySelector('[data-asset-swatches]')
  for (const id of [group.id, ball.id]) {
    editor.select([id])
    flushSync()
    // the controls load on use (svg-asset-library.md, 11)
    await vi.waitFor(() => expect(swatches()).not.toBeNull())
    const rows = [...swatches()!.querySelectorAll('[data-asset-swatch]')]
    expect(rows.map((r) => r.getAttribute('data-asset-swatch'))).toEqual([
      'wood',
      'outline',
      'accent',
      'light',
    ])
    // a chip per base and per tone, each titled with its reference
    const titles = [...swatches()!.querySelectorAll<HTMLElement>('button[title]')].map(
      (b) => b.title,
    )
    expect(titles).toEqual(['wood', 'wood.shade', 'outline', 'accent', 'light'])
  }
  editor.select([other.id])
  flushSync()
  expect(swatches()).toBeNull()
  bar.unmount()
})
