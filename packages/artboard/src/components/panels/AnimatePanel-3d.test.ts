// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { canvas, recordAnimations, settled } from '../../../tests/animate-panel'
import { editor } from '../../store/editorStore.svelte'
import type { ElementAnimation } from '../../types'
import { createDocument, createShape } from '../../utils/factory'
import AnimatePanel from './AnimatePanel.svelte'
import { pick, shown } from '../../../tests/select'

// the panel stands alone here: no shell with a sound library
vi.mock('../config', async (original) => ({
  ...(await original<typeof import('../config')>()),
  getEditorConfig: () => ({}),
}))

const entrance: ElementAnimation = {
  effect: 'keyframes',
  duration: 920,
  delay: 0,
  order: 0,
  trigger: 'auto',
  params: {
    origin: '50 100',
    kf: JSON.stringify([
      { offset: 0, rx: 62, perspective: 1550, scale: 0.797, y: -33.9, opacity: 0 },
      { offset: 0.5, rx: 20, perspective: 1550, scale: 0.92, y: -26.3, opacity: 1 },
      { offset: 1, rx: 0, perspective: 1550, scale: 1, y: 0, opacity: 1 },
    ]),
  },
}
const fade: ElementAnimation = {
  effect: 'fade',
  duration: 600,
  delay: 0,
  order: 0,
  trigger: 'auto',
}

afterEach(() => {
  cleanup()
  document.body.replaceChildren()
  localStorage.clear()
  delete (HTMLElement.prototype as { animate?: unknown }).animate
})

async function open(...steps: ElementAnimation[]) {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.pages[0]!.elements = [
    createShape({
      id: 'card',
      width: 400,
      height: 300,
      animation: steps[0],
      animations: steps.slice(1),
    }),
    createShape({ id: 'other', animation: fade }),
  ]
  editor.loadDoc(doc)
  editor.select(['card'])
  canvas(['card', 'other'])
  const runs = recordAnimations()
  render(AnimatePanel)
  await settled()
  return runs
}

const button = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!
const toggle = () => button('[data-change-effect]')
const picker = () => document.querySelector('[data-motion-picker="effect"]')
const value = (key: string) =>
  document.querySelector(`[data-param="${key}"] .param-value`)?.textContent
const hinge = () => document.querySelector('[data-param="hinge"] [role="combobox"]')!
const range = (key: string, n: number) =>
  fireEvent.change(document.querySelector(`[data-param="${key}"] input[type="range"]`)!, {
    target: { value: String(n) },
  })
const values = () => [value('turn'), value('depth'), shown(hinge())]
const order = (selector: string) => [...document.querySelectorAll(selector)]

it('a 3D turn step shows Turn, Depth and Hinge before Preview', async () => {
  await open(entrance)
  const params = document.querySelector('[data-motion-params="keyframes"]')!
  expect(
    [...params.querySelectorAll<HTMLElement>('[data-param]')].map((p) => p.dataset.param),
  ).toEqual(['turn', 'depth', 'hinge'])
  expect(values()).toEqual(['62 °', '1550 px', 'Bottom'])
  expect(order('[data-sound-picker], [data-motion-params], .preview')).toEqual([
    document.querySelector('[data-sound-picker]'),
    params,
    button('.preview'),
  ])
})

it('Turn, Depth and Hinge are each one undo step', async () => {
  const runs = await open(entrance)
  const original = ['62 °', '1550 px', 'Bottom']
  const turned = ['30 °', '1550 px', 'Bottom']
  const deepened = ['30 °', '800 px', 'Bottom']
  await range('turn', 30)
  expect(runs.at(-1)?.frames[0]?.transform).toContain('rotateX(30deg)')
  expect(values()).toEqual(turned)
  await range('depth', 800)
  expect(runs.at(-1)?.frames[0]?.transform).toContain('perspective(800px)')
  expect(values()).toEqual(deepened)
  const count = runs.length
  pick(hinge(), '50 0')
  expect(runs.length).toBeGreaterThan(count)
  expect(values()).toEqual(['30 °', '800 px', 'Top'])
  for (const previous of [deepened, turned, original]) {
    editor.undo()
    flushSync()
    expect(values()).toEqual(previous)
  }
  expect(editor.page.elements[0]!.animation).toEqual(entrance)
})

it('a Custom motion step without a turn shows no 3D parameters', async () => {
  await open({ ...entrance, params: { kf: '[{"offset":0,"rotate":90}]' } })
  expect(button('[data-effect]').textContent).toContain('Emphasis: Custom motion')
  expect(button('.preview').textContent).toContain('Preview')
  expect(document.querySelector('[data-motion-params]')).toBeNull()
})

it("Card flip's Depth changes its perspective", async () => {
  const runs = await open({ ...fade, effect: 'card-flip' })
  expect(value('depth')).toBe('4 ×')
  await range('depth', 2.5)
  expect(value('depth')).toBe('2.5 ×')
  expect(runs.at(-1)?.frames[0]?.transform).toContain('perspective(1000px)')
  await range('depth', 4)
  expect(editor.page.elements[0]!.animation?.params).toBeUndefined()
  expect(runs.at(-1)?.frames[0]?.transform).toContain('perspective(1600px)')
})

it('the parameters and Preview sit above the folded list', async () => {
  await open(entrance)
  expect(toggle().getAttribute('aria-expanded')).toBe('false')
  expect(picker()).toBeNull()
  await fireEvent.click(toggle())
  await settled()
  expect(toggle().getAttribute('aria-expanded')).toBe('true')
  expect(
    order('[data-motion-params], .preview, [data-change-effect], [data-motion-picker]'),
  ).toEqual([
    document.querySelector('[data-motion-params]'),
    button('.preview'),
    toggle(),
    picker(),
  ])
})

it('Change effect opens the list and a pick folds it', async () => {
  await open(entrance, fade)
  await fireEvent.click(toggle())
  await settled()
  await fireEvent.click(button('[data-pick-effect="rise"]'))
  expect(button('[data-effect="rise"]').textContent).toContain('Entrance: Rise')
  expect(picker()).toBeNull()
  await fireEvent.click(toggle())
  await fireEvent.click(button('[data-effect="fade"]'))
  expect(picker()).toBeNull()
  await fireEvent.click(toggle())
  editor.select(['other'])
  flushSync()
  expect(picker()).toBeNull()
})

it('Custom motion is offered only to a Custom motion step', async () => {
  await open(entrance, fade)
  const custom = () => button('[data-pick-effect="keyframes"]')
  await fireEvent.click(toggle())
  await settled()
  expect(custom().getAttribute('aria-pressed')).toBe('true')
  await fireEvent.click(button('[data-add-animation]'))
  expect(picker()).not.toBeNull()
  expect(button('.preview')).toBeNull()
  expect(custom()).toBeNull()
  await fireEvent.click(button('[data-effect="fade"]'))
  await fireEvent.click(toggle())
  await settled()
  expect(button('[data-pick-effect="rise"]')).not.toBeNull()
  expect(custom()).toBeNull()
  for (let i = 0; i < 2; i++) await fireEvent.click(button('.remove-effect'))
  await settled()
  expect(button('[data-pick-effect="rise"]')).not.toBeNull()
  expect(custom()).toBeNull()
})

it('the list names a 3D entrance by its content', async () => {
  await open(fade, { ...entrance, order: 1 })
  expect(button('[data-effect="keyframes"]').textContent).toContain('Entrance: 3D turn')
  editor.select([])
  flushSync()
  expect(order('.step-effect').map((el) => el.textContent)).toEqual([
    '· Entrance: Fade',
    '· Entrance: Fade',
    '· Entrance: 3D turn',
  ])
})
