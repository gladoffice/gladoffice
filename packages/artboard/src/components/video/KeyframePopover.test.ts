// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A keyframe's popover on the timeline (docs/spec/video.md, 3, Keyframe lane).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { effectsOf } from '../../animation/effects'
import { keyframesAt, parseKeyframes } from '../../animation/effects/keyframes'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createShape } from '../../utils/factory'
import { laneKeyframes } from '../../video/keyframe-lane'
import KeyframePopover from './KeyframePopover.svelte'
import { pick, rows } from '../../../tests/select'

afterEach(() => document.body.replaceChildren())

function open() {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.pages[0]!.advanceAfter = 5000
  doc.pages[0]!.elements = [
    createShape({
      id: 'box',
      animations: [
        {
          effect: 'keyframes',
          trigger: 'auto',
          order: 0,
          delay: 0,
          at: 1000,
          duration: 1000,
          params: {
            kf: JSON.stringify([
              { offset: 0, x: 0, opacity: 0 },
              { offset: 0.5, x: 20 },
              { offset: 1, x: 100, opacity: 1 },
            ]),
          },
        },
      ],
    }),
  ]
  editor.loadDoc(doc)
  const onClose = vi.fn()
  const onMoved = vi.fn()
  const view = render(KeyframePopover, {
    kfRef: { id: 'box', index: 0, key: 1 },
    x: 10,
    y: 10,
    onClose,
    onMoved,
  })
  flushSync()
  const field = (name: string) =>
    view.container.querySelector<HTMLInputElement>(`[data-kf-field="${name}"]`)!
  return { view, field, onClose, onMoved }
}

const kf = () => parseKeyframes(effectsOf(editor.page.elements[0]!)[0]!.params?.kf)

it("editing a keyframe's values and easing changes the frame at that time", async () => {
  const { view, field } = open()
  // its own values; a property it leaves out is empty, the step's value there its placeholder
  expect(field('time').value).toBe('0:01.5')
  expect(field('x').value).toBe('20')
  expect([field('opacity').value, field('opacity').placeholder]).toEqual(['', '50'])
  expect([field('scale').value, field('scale').placeholder]).toEqual(['', '100'])
  // each number shows its unit inside, but a position: a video is px only (docs/spec/shell.md,
  // Units inside number fields; owner 2026-12-07)
  const unit = (input: HTMLInputElement) =>
    document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent
  expect(['x', 'scale', 'rotate', 'opacity', 'blur', 'skewX'].map((f) => unit(field(f)))).toEqual([
    undefined,
    '%',
    '°',
    '%',
    'px',
    '°',
  ])
  expect(unit(view.container.querySelector<HTMLInputElement>('[data-kf-clip="0"]')!)).toBe('%')
  const steps = editor.past.length
  // a change is one undo step; Enter commits as the change does, once
  await fireEvent.input(field('x'), { target: { value: '40' } })
  await fireEvent.keyDown(field('x'), { key: 'Enter' })
  await fireEvent.change(field('x'))
  field('opacity').value = '80'
  await fireEvent.change(field('opacity'))
  pick(view.container.querySelector('[data-kf-field="ease"]')!, 'overshoot')
  expect(editor.past.length - steps).toBe(3)
  expect(kf()[1]).toEqual({ offset: 0.5, x: 40, opacity: 0.8, ease: 'overshoot' })
  // the frame at that time is the keyframe's
  expect(keyframesAt(kf(), 0.5)).toMatchObject({ x: 40, opacity: 0.8 })
  // an emptied field leaves the property out again; Linear is no easing
  field('opacity').value = ''
  await fireEvent.change(field('opacity'))
  pick(view.container.querySelector('[data-kf-field="ease"]')!, '')
  expect(kf()[1]).toEqual({ offset: 0.5, x: 40 })
  // the clip: one side given, the others take the step's value there
  const top = view.container.querySelector<HTMLInputElement>('[data-kf-clip="0"]')!
  top.value = '25'
  await fireEvent.change(top)
  expect(kf()[1]!.inset).toEqual([25, 0, 0, 0])
  // every side emptied, one after another: the clip goes
  for (const side of [0, 1, 2, 3]) {
    const input = view.container.querySelector<HTMLInputElement>(`[data-kf-clip="${side}"]`)!
    input.value = ''
    await fireEvent.change(input)
  }
  expect(kf()[1]!.inset).toBeUndefined()
  view.unmount()
})

it('retyping rounded keyframe values commits only the edited clip side', async () => {
  const { field, view } = open()
  const top = view.container.querySelector<HTMLInputElement>('[data-kf-clip="0"]')!
  const right = view.container.querySelector<HTMLInputElement>('[data-kf-clip="1"]')!
  await fireEvent.change(field('x'), { target: { value: '2.34567' } })
  await fireEvent.change(top, { target: { value: '1.23456' } })
  await fireEvent.change(right, { target: { value: '3.45678' } })
  for (const input of [field('x'), right]) {
    await fireEvent.input(input)
    await fireEvent.keyDown(input, { key: 'Enter' })
  }
  expect(kf()[1]).toMatchObject({ x: 2.35, inset: [1.23456, 3.46, 0, 0] })
  view.unmount()
})

it("a keyframe's time field moves it and Delete keyframe removes it", async () => {
  const { view, field, onMoved, onClose } = open()
  await fireEvent.change(field('time'), { target: { value: '0:01.53' } })
  expect(laneKeyframes(editor.page, 'box')[1]!.t).toBe(1530)
  await fireEvent.input(field('time'), { target: { value: '0:01.5' } })
  await fireEvent.keyDown(field('time'), { key: 'Enter' })
  expect(laneKeyframes(editor.page, 'box')[1]!.t).toBe(1500)
  field('time').value = '0:01.8'
  await fireEvent.change(field('time'))
  expect(laneKeyframes(editor.page, 'box').map((k) => k.t)).toEqual([1000, 1800, 2000])
  expect(onMoved).toHaveBeenCalledWith({ id: 'box', index: 0, key: 1 })
  await fireEvent.click(view.getByRole('button', { name: 'Delete keyframe' }))
  expect(laneKeyframes(editor.page, 'box').map((k) => k.t)).toEqual([1000, 2000])
  expect(onClose).toHaveBeenCalledWith('deleted')
  // the delete and the move are one undo step each
  editor.undo()
  expect(laneKeyframes(editor.page, 'box').map((k) => k.t)).toEqual([1000, 1800, 2000])
  editor.undo()
  expect(laneKeyframes(editor.page, 'box').map((k) => k.t)).toEqual([1000, 1500, 2000])
  view.unmount()
})

it('each easing of the menu is stored on the keyframe and shapes the motion after it', async () => {
  const { view } = open()
  const ease = view.container.querySelector('[data-kf-field="ease"]')!
  const ids = rows(ease).map((o) => o.value)
  expect(ids).toEqual([
    '',
    'settle',
    'reveal',
    'glide',
    'leave',
    'overshoot',
    'ink',
    'classic',
    'spring-gentle',
    'spring-bouncy',
    'spring-snappy',
  ])
  // x runs from 20 (offset 0.5) to 100 (offset 1): the value a quarter of the way in
  const quarter = new Map<string, number>()
  for (const id of ids) {
    pick(ease, id)
    expect(kf()[1]!.ease).toBe(id || undefined)
    quarter.set(id, keyframesAt(kf(), 0.625).x as number)
  }
  // Linear is a straight line; every named easing bends it its own way
  expect(quarter.get('')).toBeCloseTo(40)
  for (const id of ids.slice(1)) expect(quarter.get(id), id).not.toBeCloseTo(40, 1)
  expect(new Set([...quarter.values()].map((v) => v.toFixed(3))).size).toBe(ids.length)
  // each pick was one undo step: one undo puts the easing before the last pick back
  editor.undo()
  expect(kf()[1]!.ease).toBe(ids.at(-2) || undefined)
  editor.redo()
  expect(kf()[1]!.ease).toBe(ids.at(-1))
  view.unmount()
})
