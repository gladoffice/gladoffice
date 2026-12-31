// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The folded preview (docs/spec/leaflets.md).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument } from '../../utils/factory'
import { pageItems } from '../canvas/contextMenu'
import { ui } from '../uiState.svelte'
import FoldPreview from './FoldPreview.svelte'

vi.mock('../config', () => ({ getEditorConfig: () => ({}) }))
vi.mock('../../export/rasterize', () => ({
  rasterizePageToDataUrl: async (
    page: { id: string },
    _width: number,
    _height: number,
    { number }: { number: number },
  ) => `data:image/png,${page.id}-${number}`,
}))

afterEach(() => {
  ui.dialog = null
  document.body.replaceChildren()
})

const faces = (side: string) => [
  ...document.querySelectorAll<HTMLElement>(`[data-fold-face="${side}"]`),
]
const pictured = (face: HTMLElement) => face.style.backgroundImage

it("the preview shows each panel's two sides and closes with the slider", async () => {
  editor.loadDoc({ ...createDocument({ width: 1123, height: 794 }), kind: 'design' as const })
  const offered = () =>
    pageItems().find((i) => i !== 'divider' && 'label' in i && i.label === 'Folded preview…')
  expect(offered()).toBeUndefined()
  editor.resizeDoc(1123, 794, true, { type: 'roll' })
  const entry = offered() as { onClick: () => void }
  entry.onClick()
  expect(ui.dialog).toBe('fold-preview')
  const outside = editor.page.id
  const view = render(FoldPreview)
  flushSync()
  await vi.waitFor(() => {
    expect(faces('outside')).toHaveLength(3)
    for (const face of faces('outside')) expect(pictured(face)).toContain(outside)
  })
  // no page for the other side yet: blank paper
  for (const face of faces('inside')) expect(pictured(face)).toBe('')

  const turned = () =>
    faces('inside').map(
      (face) => (face.parentElement!.style.transform.match(/rotate/g) ?? []).length,
    )
  expect(turned()).toEqual([1, 0, 1])
  const slider = document.querySelector<HTMLInputElement>('[data-fold-preview] input')!
  await fireEvent.input(slider, { target: { value: '1' } })
  for (const i of [0, 2])
    expect(
      Math.abs(
        Number(
          /rotateY\((-?[\d.]+)deg/.exec(faces('inside')[i]!.parentElement!.style.transform)![1],
        ),
      ),
    ).toBe(180)
  // opened again, the sheet is partly folded as at first
  ui.dialog = null
  flushSync()
  ui.dialog = 'fold-preview'
  flushSync()
  expect(document.querySelector<HTMLInputElement>('[data-fold-preview] input')!.value).toBe('0.3')
  // its pictures first: of two imports of a stand-in at once, Vitest gives one the real module
  await vi.waitFor(() => {
    for (const face of faces('outside')) expect(pictured(face)).toContain(outside)
  })

  editor.addPage()
  flushSync()
  await vi.waitFor(() => {
    for (const face of faces('inside')) expect(pictured(face)).toContain(`${editor.page.id}-2`)
    for (const face of faces('outside')) expect(pictured(face)).toContain(outside)
  })
  view.unmount()
})
