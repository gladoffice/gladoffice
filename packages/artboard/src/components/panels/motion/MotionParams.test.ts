// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// An effect's own parameters in the Animate panel (docs/spec/editors/design-animation.md):
// Draw on's Direction, Start and End (docs/spec/motion/build-foundation.md, Draw range).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { effectRow } from '../../../animation/catalogue'
import MotionParams from './MotionParams.svelte'

afterEach(() => document.body.replaceChildren())

it('Draw on shows Direction, Start and End and writes them as params', async () => {
  const onChange = vi.fn()
  const view = render(MotionParams, { row: effectRow('draw-on')!, params: undefined, onChange })
  flushSync()
  const box = view.container.querySelector<HTMLElement>('[data-motion-params="draw-on"]')!
  // the defaults: forward over the whole stroke, Fill after first
  expect(
    [...box.querySelectorAll('[data-param]')].map((p) => p.getAttribute('data-param')),
  ).toEqual(['fill', 'direction', 'from', 'to'])
  const ways = [...box.querySelectorAll<HTMLButtonElement>('[data-param="direction"] button')]
  expect(ways.map((b) => b.textContent?.trim())).toEqual(['From start', 'From end', 'Center'])
  expect(ways[0]!.getAttribute('aria-pressed')).toBe('true')
  const range = (key: string) =>
    box.querySelector<HTMLInputElement>(`[data-param="${key}"] input[type="range"]`)!
  expect([range('from').value, range('to').value]).toEqual(['0', '1'])
  expect(box.querySelector('[data-param="to"]')!.textContent).toContain('100 %')

  await fireEvent.click(ways[1]!)
  expect(onChange).toHaveBeenLastCalledWith('direction', 'reverse')
  range('from').value = '0.2'
  await fireEvent.change(range('from'))
  expect(onChange).toHaveBeenLastCalledWith('from', 0.2)
  range('to').value = '0.8'
  await fireEvent.change(range('to'))
  expect(onChange).toHaveBeenLastCalledWith('to', 0.8)
  // a value equal to the default is removed
  range('to').value = '1'
  await fireEvent.change(range('to'))
  expect(onChange).toHaveBeenLastCalledWith('to', undefined)
  view.unmount()
})
