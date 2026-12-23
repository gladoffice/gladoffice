// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Animate panel's commands and what each writes (docs/spec/editors.md, Animate panel;
// docs/spec/motion.md, 5.1 and 9.20): remove, duration and delay, Starts, the previews, the
// page's steps, the transition's None and Advance after, Rehearse timings, the camera, Auto-
// animate all pages, and a print document's "Show effects anyway".
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { effectsOf } from '../../animation/effects'
import { editor } from '../../store/editorStore.svelte'
import type { ArtboardDocument, ElementAnimation } from '../../types'
import { createDocument, createPage, createShape, createText } from '../../utils/factory'
import { finishDialog, overlays } from '../overlays.svelte'
import { ui } from '../uiState.svelte'
import AnimatePanel from './AnimatePanel.svelte'
import {
  canvas,
  recordAnimations as animationsStarted,
  settled as ready,
} from '../../../tests/animate-panel'
import { pick } from '../../../tests/select'

// sounds never play here
vi.mock('../../sound/player', () => ({
  previewSound: vi.fn(),
  createSoundPlayer: () => ({
    muted: false,
    play: () => undefined,
    prepare: () => undefined,
    close: () => undefined,
  }),
}))
// the host's template library: a document from a menu template is meant for print
vi.mock('../config', () => ({
  getEditorConfig: () => ({
    templates: { index: [{ id: 'menu-1', category: 'menu' }] },
  }),
}))

vi.setConfig({ testTimeout: 30_000 })

afterEach(() => {
  localStorage.clear()
  ui.presenting = false
  ui.rehearse = false
  document.body.replaceChildren()
  delete (HTMLElement.prototype as { animate?: unknown }).animate
})

const load = (doc: ArtboardDocument, selected: string[] = []) => {
  editor.loadDoc(doc)
  editor.select(selected)
}
const deck = () => ({ ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const })
const anim = (effect: string, over: Partial<ElementAnimation> = {}): ElementAnimation =>
  ({ effect, duration: 600, delay: 0, trigger: 'click', order: 0, ...over }) as ElementAnimation
/** a deck slide with one shape, `s`, animated with `effects` */
function shapeWith(...effects: ElementAnimation[]) {
  const doc = deck()
  const el = createShape({ id: 's' })
  if (effects.length === 1) el.animation = effects[0]
  else if (effects.length) el.animations = effects
  doc.pages[0]!.elements = [el]
  load(doc, ['s'])
}
const effects = () => effectsOf(editor.page.elements[0]!)
const byText = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent?.trim() === name,
  )!
/** the number field labelled `label` (Duration, Delay) */
const field = (label: string) =>
  [...document.querySelectorAll<HTMLLabelElement>('label.number-field')]
    .find((l) => l.textContent?.includes(label))!
    .querySelector('input')!

it('Remove animation deletes the effect and undo brings it back', async () => {
  shapeWith(anim('fade'), anim('zoom'))
  const pane = render(AnimatePanel)
  await ready()
  const remove = pane.getAllByRole('button', { name: 'Remove animation' })
  expect(remove).toHaveLength(2)
  await fireEvent.click(remove[0]!)
  expect(effects().map((a) => a.effect)).toEqual(['zoom'])
  editor.undo()
  expect(effects().map((a) => a.effect)).toEqual(['fade', 'zoom'])
  // the last one: the element no longer animates
  editor.redo()
  flushSync()
  await fireEvent.click(pane.getByRole('button', { name: 'Remove animation' }))
  expect(effects()).toEqual([])
  pane.unmount()
})

it('Duration and Delay write the edited effect, each as one undo step', async () => {
  shapeWith(anim('fade', { duration: 600, delay: 0 }))
  const pane = render(AnimatePanel)
  await ready()
  const duration = field('Duration')
  expect(duration.value).toBe('600')
  await fireEvent.input(duration, { target: { value: '1500' } })
  await fireEvent.blur(duration)
  expect(effects()[0]).toMatchObject({ duration: 1500, delay: 0 })
  const delay = field('Delay')
  await fireEvent.input(delay, { target: { value: '250' } })
  await fireEvent.blur(delay)
  expect(effects()[0]).toMatchObject({ duration: 1500, delay: 250 })
  // limits: a delay past ten seconds is held at ten
  await fireEvent.input(delay, { target: { value: '99999' } })
  await fireEvent.blur(delay)
  expect(effects()[0]!.delay).toBe(10000)
  editor.undo()
  editor.undo()
  expect(effects()[0]).toMatchObject({ duration: 1500, delay: 0 })
  editor.undo()
  expect(effects()[0]!.duration).toBe(600)
  pane.unmount()
})

it('Starts sets the trigger of the edited effect', async () => {
  shapeWith(anim('fade', { trigger: 'click' }))
  const pane = render(AnimatePanel)
  await ready()
  const options = [...document.querySelectorAll('[data-trigger] button')].map((b) =>
    b.textContent!.trim(),
  )
  expect(options).toEqual(expect.arrayContaining(['With the page', 'On click']))
  await fireEvent.click(pane.getByRole('button', { name: 'With the page' }))
  expect(effects()[0]!.trigger).toBe('auto')
  await fireEvent.click(pane.getByRole('button', { name: 'On click' }))
  expect(effects()[0]!.trigger).toBe('click')
  pane.unmount()
})

it('a trigger being browsed survives an edit, and another effect or an undone trigger shows its own', async () => {
  shapeWith(anim('fade'), anim('zoom'))
  const pane = render(AnimatePanel)
  await ready()
  const shown = () =>
    document
      .querySelector('[data-trigger] [aria-pressed="true"], [data-trigger] [aria-checked="true"]')
      ?.textContent?.trim()
  const editDuration = async (value: string) => {
    await fireEvent.input(field('Duration'), { target: { value } })
    await fireEvent.blur(field('Duration'))
    flushSync()
  }
  expect(shown()).toBe('On click')
  // Fade does not loop: only the list follows
  await fireEvent.click(pane.getByRole('button', { name: 'Loop' }))
  await editDuration('1500')
  expect(effects()[0]).toMatchObject({ duration: 1500, trigger: 'click' })
  expect(shown()).toBe('Loop')
  await fireEvent.click(document.querySelectorAll('[data-effect]')[1]!)
  expect(shown()).toBe('On click')
  await fireEvent.click(pane.getByRole('button', { name: 'With the page' }))
  editor.undo()
  flushSync()
  expect(shown()).toBe('On click')
  pane.unmount()
})

it('removing one of two equal effects ends the browsing of a trigger', async () => {
  shapeWith(anim('fade'), anim('fade'))
  const pane = render(AnimatePanel)
  await ready()
  const pressed = (name: string) =>
    pane.getByRole('button', { name }).getAttribute('aria-pressed') === 'true'
  await fireEvent.click(pane.getByRole('button', { name: 'Loop' }))
  expect(pressed('Loop')).toBe(true)
  await fireEvent.click(pane.getAllByRole('button', { name: 'Remove animation' })[0]!)
  flushSync()
  expect(effects()).toHaveLength(1)
  expect(pressed('On click')).toBe(true)
  pane.unmount()
})

it("Preview plays the edited effect on the element's node with its duration", async () => {
  shapeWith(anim('fade', { duration: 700 }))
  const nodes = canvas(['s'])
  const started = animationsStarted()
  const pane = render(AnimatePanel)
  await ready()
  await fireEvent.click(byText('Preview'))
  const own = started.filter((a) => a.el === nodes.s)
  expect(own.length).toBeGreaterThan(0)
  // a fade in: from transparent to its own opacity, over the effect's time
  const fade = own.find((a) => a.frames.some((f) => f.opacity !== undefined))!
  expect(Number(fade.frames[0]!.opacity)).toBe(0)
  expect(Number(fade.frames.at(-1)!.opacity)).toBe(1)
  expect(fade.options.duration).toBe(700)
  pane.unmount()
})

it('Preview page plays every animated element of the page and the steps select theirs', async () => {
  const doc = deck()
  const a = createText({ id: 'a', text: 'First' })
  a.animation = anim('fade', { trigger: 'auto' })
  const b = createShape({ id: 'b' })
  b.animation = anim('zoom', { trigger: 'click' })
  doc.pages[0]!.elements = [a, b, createShape({ id: 'still' })]
  load(doc)
  const nodes = canvas(['a', 'b', 'still'])
  const started = animationsStarted()
  const pane = render(AnimatePanel)
  await ready()
  vi.useFakeTimers()
  await fireEvent.click(byText('Preview page'))
  // the page's first step plays at once; the click step follows on its own
  await vi.advanceTimersByTimeAsync(3000)
  vi.useRealTimers()
  const on = new Set(started.map((s) => s.el))
  expect(on.has(nodes.a!)).toBe(true)
  expect(on.has(nodes.b!)).toBe(true)
  expect(on.has(nodes.still!)).toBe(false)
  // a step of the page's list selects its element
  const steps = [...document.querySelectorAll<HTMLButtonElement>('.step-name')]
  expect(steps.map((s) => s.textContent)).toEqual([
    expect.stringContaining('Fade'),
    expect.stringContaining('On click'),
  ])
  await fireEvent.click(steps[1]!)
  expect(editor.selection).toEqual(['b'])
  pane.unmount()
})

it('the page transition None removes it, and Advance after writes the time', async () => {
  const doc = deck()
  doc.pages[0]!.transition = { effect: 'cube', duration: 800 }
  load(doc)
  const pane = render(AnimatePanel)
  await ready()
  const none = document.querySelector<HTMLButtonElement>('[data-transition="none"]')!
  expect(none.getAttribute('aria-pressed')).toBe('false')
  await fireEvent.click(none)
  expect(editor.page.transition).toBeUndefined()
  editor.undo()
  expect(editor.page.transition?.effect).toBe('cube')

  const after = document.querySelector<HTMLInputElement>('[data-advance-after] input')!
  await fireEvent.change(after, { target: { value: '2.5' } })
  expect(editor.page.advanceAfter).toBe(2500)
  // a negative time is none; an empty field removes it
  await fireEvent.change(after, { target: { value: '-3' } })
  expect(editor.page.advanceAfter).toBe(0)
  await fireEvent.change(after, { target: { value: '' } })
  expect(editor.page.advanceAfter).toBeUndefined()
  pane.unmount()
})

it('the camera: a move, its options, and None', async () => {
  load(deck())
  const pane = render(AnimatePanel)
  await ready()
  await fireEvent.click(document.querySelector<HTMLButtonElement>('[data-camera="drift"]')!)
  expect(editor.page.camera).toEqual({ move: 'drift' })
  await ready()
  pick(
    document.querySelector(
      '[data-motion-params="drift"] [data-param="direction"] [role="combobox"]',
    )!,
    'up',
  )
  expect(editor.page.camera).toEqual({ move: 'drift', direction: 'up' })
  const amount = document.querySelector<HTMLInputElement>(
    '[data-motion-params="drift"] [data-param="amount"] input',
  )!
  await fireEvent.change(amount, { target: { value: String(Number(amount.max)) } })
  expect(editor.page.camera?.amount).toBeCloseTo(0.03)
  await fireEvent.click(document.querySelector<HTMLButtonElement>('[data-camera="none"]')!)
  expect(editor.page.camera).toBeUndefined()
  editor.undo()
  expect(editor.page.camera).toMatchObject({ move: 'drift', direction: 'up' })
  pane.unmount()
})

it('Auto-animate all pages animates every slide in one undo step', async () => {
  const doc = deck()
  doc.pages = [createPage(), createPage(), createPage()]
  doc.pages.forEach((p, i) => {
    p.elements = [
      createText({ id: `t${i}`, text: `Title ${i}`, fontSize: 80 }),
      createText({ id: `b${i}`, text: `Body text of slide ${i}`, y: 400 }),
    ]
  })
  load(doc)
  const steps = editor.past.length
  const pane = render(AnimatePanel)
  await ready()
  await fireEvent.click(byText('Auto-animate all pages'))
  for (const p of editor.doc.pages)
    expect(p.elements.some((e) => effectsOf(e).length > 0)).toBe(true)
  expect(editor.past.length).toBe(steps + 1)
  editor.undo()
  for (const p of editor.doc.pages) for (const e of p.elements) expect(effectsOf(e)).toEqual([])
  pane.unmount()
})

it('Rehearse timings starts the show, and Keep writes each slide its time', async () => {
  const doc = deck()
  doc.pages = [createPage(), createPage()]
  load(doc)
  const pane = render(AnimatePanel)
  await ready()
  await fireEvent.click(document.querySelector<HTMLButtonElement>('[data-rehearse]')!)
  expect(ui.rehearse).toBe(true)
  expect(ui.presenting).toBe(true)
  pane.unmount()

  vi.useFakeTimers()
  const { default: PresentMode } = await import('../dialogs/PresentMode.svelte')
  const show = mount(PresentMode, {
    target: document.body.appendChild(document.createElement('div')),
  })
  flushSync()
  vi.advanceTimersByTime(3000)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
  flushSync()
  vi.advanceTimersByTime(1500)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  flushSync()
  vi.useRealTimers()
  expect(overlays.dialog?.title).toBe('Keep the new slide timings?')
  finishDialog('keep')
  await tick()
  await Promise.resolve()
  // rounded to a tenth of a second, as PowerPoint records them
  expect(editor.doc.pages[0]!.advanceAfter).toBe(3000)
  expect(editor.doc.pages[1]!.advanceAfter).toBe(1500)
  void unmount(show)
})

it('a print design shows its note until Show effects anyway offers the effects', async () => {
  const doc = { ...createDocument({ width: 1240, height: 1754 }), kind: 'design' as const }
  doc.template = 'menu-1'
  doc.pages[0]!.elements = [createShape({ id: 's' })]
  load(doc, ['s'])
  const pane = render(AnimatePanel)
  await ready()
  expect(document.querySelector('[data-print-note]')).not.toBeNull()
  expect(document.querySelector('[data-pick-effect]')).toBeNull()
  await fireEvent.click(pane.getByRole('button', { name: 'Show effects anyway' }))
  await ready()
  expect(document.querySelector('[data-print-note]')).toBeNull()
  await fireEvent.click(document.querySelector<HTMLButtonElement>('[data-pick-effect="fade"]')!)
  expect(effects()[0]?.effect).toBe('fade')
  expect(document.querySelector('[data-pick-effect]')).toBeNull()
  await fireEvent.click(document.querySelector('[data-change-effect]')!)
  await ready()
  await fireEvent.click(document.querySelector('[data-pick-effect="rise"]')!)
  expect(effects().map((a) => a.effect)).toEqual(['rise'])
  pane.unmount()
})

it('Move down and Move up keep the focus on the step they move', async () => {
  const doc = deck()
  doc.pages[0]!.elements = ['a', 'b', 'c'].map((id, order) =>
    createShape({ id, animation: anim('fade', { order }) }),
  )
  load(doc)
  render(AnimatePanel)
  await ready()
  const step = (name: string, i: number) =>
    [...document.querySelectorAll<HTMLButtonElement>(`[aria-label="${name}"]`)][i]!
  const press = async (button: HTMLButtonElement) => {
    button.focus()
    await fireEvent.click(button)
    await tick()
  }
  await press(step('Move down', 0))
  expect(document.activeElement).toBe(step('Move down', 1))
  await press(step('Move up', 2))
  expect(document.activeElement).toBe(step('Move up', 1))
  // the first step has no Move up: its other button takes the focus
  await press(step('Move up', 1))
  expect(document.activeElement).toBe(step('Move down', 0))
})
