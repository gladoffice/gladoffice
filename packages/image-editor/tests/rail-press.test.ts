// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A long press made before its code is there (docs/spec/image-editor.md, Budgets)
import { expect, it, vi } from 'vitest'

const { code, arrive } = vi.hoisted(() => {
  let arrive!: () => void
  return { code: new Promise<void>((resolve) => (arrive = resolve)), arrive }
})
vi.mock('@gladoffice/ui/press-menu', async (original) => {
  await code
  return original()
})
const { pressGroup } = await import('../src/editor/popups')

type Args = Parameters<typeof pressGroup>

it('a long press begun before its code arrives opens the flyout while held, and is a click once released', async () => {
  const press = (id: string, pointerId: number) => {
    const group = { group: { id }, tools: [{}, {}] } as unknown as Args[2]
    const root = document.createElement('div')
    const button = root.appendChild(document.createElement('button'))
    button.dataset.peGroup = id
    const ed = { root, activeGroup: 'move', flyout: null as unknown }
    button.addEventListener('pointerdown', (e) => pressGroup(ed as unknown as Args[0], e, group))
    button.dispatchEvent(new PointerEvent('pointerdown', { button: 0, pointerId }))
    return { ed, group }
  }
  const released = press('marquee', 1)
  window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }))
  const held = press('lasso', 2)
  arrive()
  await vi.waitFor(() => expect(held.ed.flyout).toMatchObject({ group: held.group }), 10_000)
  expect(released.ed.flyout).toBeNull()
})
