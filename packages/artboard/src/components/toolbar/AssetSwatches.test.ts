// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A native SVG asset's swatches in the context toolbar (docs/spec/svg-asset-library.md, 11).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { assetElements } from '../../media/svg-asset-native'
import type { GroupElement } from '../../types'
import { createDocument, createShape } from '../../utils/factory'
import { motionOf, motionParts } from '../../utils/assetMotion'
import { assetMotions } from '../../media/svg-asset-motion'
import ContextToolbar from './ContextToolbar.svelte'

const WALKER = readFileSync(
  resolve(process.cwd(), '../../tools/svg-assets/tests/fixtures/people-walker-jacket-flat-cut.svg'),
  'utf8',
)
const host = vi.hoisted(() => ({
  own: [] as string[],
  fetchSvgAsset: vi.fn(),
  templates: { index: [{ id: 'cv', category: 'resume' }] },
}))
vi.mock('../../media/svg-asset-motion', async (original) => {
  const module = await original<typeof import('../../media/svg-asset-motion')>()
  return { ...module, assetMotions: vi.fn(module.assetMotions) }
})
vi.mock('../config', async (original) => ({
  ...(await original<typeof import('../config')>()),
  getEditorConfig: () => ({ templates: host.templates }),
}))
vi.mock('../../host/capabilities', async (original) => ({
  ...(await original<typeof import('../../host/capabilities')>()),
  svgSamples: async () => ({
    svgLibraryAsset: (id: string) => ({ id, name: id, url: 'https://x/#', motions: host.own }),
    fetchSvgAsset: host.fetchSvgAsset,
  }),
}))

const CRATE = readFileSync(
  resolve(process.cwd(), 'src/media/fixtures/objects-crate-shaded-game.svg'),
  'utf8',
)

afterEach(() => {
  document.body.replaceChildren()
  host.own = []
  host.fetchSvgAsset.mockReset()
})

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

// ── the Motion menu (docs/spec/svg-asset-library.md, 10)

/** the toolbar with an asset's group selected, once its swatches are there */
async function selected(svg: string, template?: string) {
  editor.loadDoc({
    ...createDocument({ width: 1000, height: 800 }),
    ...(template ? { template } : {}),
  })
  const group = assetElements(svg, { width: 600 }).group
  editor.addElements([group])
  editor.select([group.id])
  const bar = render(ContextToolbar)
  await vi.waitFor(() =>
    expect(bar.container.querySelector('[data-asset-swatches]')).not.toBeNull(),
  )
  const trigger = () => bar.container.querySelector<HTMLButtonElement>('[data-asset-motion] button')
  const rows = () => [...bar.container.querySelectorAll<HTMLButtonElement>('[role="option"]')]
  const now = () => editor.page.elements[0] as GroupElement
  return { bar, trigger, rows, now }
}
/** the menu's own promises have settled */
const settled = () => new Promise((done) => setTimeout(done, 0))

it('a figure picks a motion or none from the Motion menu, each one undo step', async () => {
  host.fetchSvgAsset.mockResolvedValue({ name: 'w.svg', bytes: new TextEncoder().encode(WALKER) })
  const { bar, trigger, rows, now } = await selected(WALKER)
  await vi.waitFor(() => expect(trigger()).not.toBeNull())
  // selecting fetches nothing
  expect(host.fetchSvgAsset).not.toHaveBeenCalled()
  const motions = assetMotions(WALKER, motionParts(now()))
  const pick = async (label: string) => {
    await fireEvent.click(trigger()!)
    await vi.waitFor(() => expect(rows().map((r) => r.textContent!.trim())).toContain(label))
    await fireEvent.click(rows().find((r) => r.textContent!.trim() === label)!)
  }
  const steps = editor.past.length
  await pick('Walk')
  expect(motionOf(now(), motions)).toBe('walk')
  expect(editor.past.length).toBe(steps + 1)
  await fireEvent.click(trigger()!)
  expect(rows().map((r) => r.textContent!.trim())).toEqual([
    'None',
    'Idle',
    'Walk',
    'Run',
    'Wave',
    'Sit',
    'Jump',
    'Talk',
  ])
  expect(
    rows()
      .find((r) => r.getAttribute('aria-selected') === 'true')
      ?.textContent?.trim(),
  ).toBe('Walk')
  await fireEvent.click(trigger()!)
  await pick('None')
  expect(motionOf(now(), motions)).toBe('')
  editor.undo()
  expect(motionOf(now(), motions)).toBe('walk')
  expect(host.fetchSvgAsset).toHaveBeenCalledTimes(1)
  bar.unmount()
})

it('the motions are baked when the menu opens, not at each change of the drawing', async () => {
  host.fetchSvgAsset.mockResolvedValue({ name: 'w.svg', bytes: new TextEncoder().encode(WALKER) })
  const { bar, trigger, rows, now } = await selected(WALKER)
  await vi.waitFor(() => expect(trigger()).not.toBeNull())
  vi.mocked(assetMotions).mockClear()
  await fireEvent.click(trigger()!)
  await vi.waitFor(() => expect(rows().length).toBe(8))
  expect(assetMotions).toHaveBeenCalledTimes(1)
  for (const x of [10, 20, 30]) {
    editor.updateElements([now().id], { x })
    flushSync()
  }
  await fireEvent.click(trigger()!)
  expect(assetMotions).toHaveBeenCalledTimes(1)
  await fireEvent.click(trigger()!)
  expect(assetMotions).toHaveBeenCalledTimes(2)
  bar.unmount()
})

it('the Motion menu says when the motions cannot be loaded, and asks again when it next opens', async () => {
  host.fetchSvgAsset.mockRejectedValue(new TypeError('offline'))
  const { bar, trigger, rows } = await selected(WALKER)
  await vi.waitFor(() => expect(trigger()).not.toBeNull())
  await fireEvent.click(trigger()!)
  await vi.waitFor(() =>
    expect(rows().map((r) => r.textContent!.trim())).toEqual(['None', 'Could not load motions']),
  )
  expect(host.fetchSvgAsset).toHaveBeenCalledTimes(1)
  await fireEvent.click(trigger()!)
  await fireEvent.click(trigger()!)
  await vi.waitFor(() => expect(host.fetchSvgAsset).toHaveBeenCalledTimes(2))
  bar.unmount()
})

it('no Motion menu for a drawing without motions or a printed document', async () => {
  const crate = await selected(CRATE)
  await settled()
  flushSync()
  expect(crate.trigger()).toBeNull()
  crate.bar.unmount()
  const cv = await selected(WALKER, 'cv')
  await settled()
  flushSync()
  expect(cv.trigger()).toBeNull()
  cv.bar.unmount()
  // the same drawing once the build knows motions of its own
  host.own = ['open-door']
  const own = await selected(CRATE)
  await vi.waitFor(() => expect(own.trigger()).not.toBeNull())
  own.bar.unmount()
})
