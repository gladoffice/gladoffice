// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A larger model's line in Settings and in its tool (docs/spec/desktop.md, Larger AI models).
import { fireEvent, render } from '@testing-library/svelte'
import { expect, it, vi } from 'vitest'

const model = vi.hoisted(() => ({
  download: undefined as
    | {
        progress: (done: number, total: number) => void
        end: () => void
        fail: (error: Error) => void
      }
    | undefined,
}))
vi.mock('../src/larger', async (original) => ({
  ...(await original<object>()),
  largerState: async () => ({ state: 'offer', bytes: 5_000_000 }),
  downloadLarger: (_id: string, progress: (done: number, total: number) => void) =>
    new Promise<void>((end, fail) => (model.download = { progress, end, fail })),
}))

import LargerModel from '../src/LargerModel.svelte'

it('a download is a progress bar that is not read at every percent, its end is said and its failure is an alert', async () => {
  const { container } = render(LargerModel, { id: 'ocr', lang: () => 'en' })
  const find = <E extends Element>(selector: string) =>
    vi.waitFor(() => {
      const found = container.querySelector<E>(selector)
      expect(found).toBeTruthy()
      return found!
    })
  await fireEvent.click(await find('[data-larger-download]'))
  model.download!.progress(1, 4)
  const bar = await find<HTMLProgressElement>('progress')
  await vi.waitFor(() => expect(bar.value).toBe(25))
  expect(bar.closest('[aria-live], [role="status"]')).toBeNull()
  model.download!.fail(new Error('offline'))
  expect((await find('[role="alert"]')).textContent).not.toBe('')
  const said = await find('[role="status"]')
  await fireEvent.click(await find('[data-larger-download]'))
  model.download!.progress(1, 4)
  await find('progress')
  expect(said.textContent).toBe('')
  model.download!.end()
  await vi.waitFor(() => expect(said.textContent).toContain('100'))
})
