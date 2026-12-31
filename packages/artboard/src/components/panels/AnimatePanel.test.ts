// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Animations pane (docs/spec/editors.md, Emphasis and exit animations).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { COMMON_SFX } from '@gladoffice/music-core/sfx-ids'
import { editor } from '../../store/editorStore.svelte'
import type { ElementAnimation } from '../../types'
import { createDocument, createShape, createText } from '../../utils/factory'
import { previewSound } from '../../sound/player'
import { isEffectSound } from '../../sound/sounds'
import AnimatePanel from './AnimatePanel.svelte'
import { recordAnimations, settled } from '../../../tests/animate-panel'
import { clearToast, lastToast } from '../../../dev/src/toasts'
import { pick, rows, shown } from '../../../tests/select'

// sounds never really play here: the preview button's calls are recorded
vi.mock('../../sound/player', () => ({ previewSound: vi.fn() }))
// the panel stands alone here: no shell with a sound library
vi.mock('../config', async (original) => ({
  ...(await original<typeof import('../config')>()),
  getEditorConfig: () => ({}),
}))

// the first render waits for the panel's lazy chunk (the picker and its previews)
vi.setConfig({ testTimeout: 30_000 })

afterEach(() => {
  localStorage.clear()
  vi.useRealTimers()
  document.body.replaceChildren()
  delete (HTMLElement.prototype as { animate?: unknown }).animate
})

it('closing the pane stops its canvas preview and leaves no style behind', async () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages[0]!.elements = [createText({ id: 'a', text: 'Hello' })]
  editor.loadDoc(doc)
  editor.select(['a'])
  // the canvas, as the player finds it
  const viewport = document.body.appendChild(document.createElement('div'))
  viewport.className = 'artboard-viewport'
  const node = viewport.appendChild(document.createElement('div'))
  node.dataset.elId = 'a'
  // the shared Select's and unit box's looks are put in once per document and stay, as meant
  const styles = () =>
    document.querySelectorAll(
      'style:not([data-gladoffice-menu-select]):not([data-gladoffice-unit-box])',
    ).length
  const before = styles()
  const runs = recordAnimations()

  const pane = render(AnimatePanel)
  await settled()
  vi.useFakeTimers()
  await fireEvent.click(document.querySelector<HTMLButtonElement>('[data-pick-effect="fade"]')!)
  // the entrance is playing on the canvas
  expect(runs.length).toBeGreaterThan(0)
  pane.unmount()
  expect(node.classList.contains('artboard-anim-hidden')).toBe(false)
  expect(runs.every((a) => a.cancel.mock.calls.length > 0)).toBe(true)
  expect(styles()).toBe(before)
  // nothing of the preview runs on afterwards
  vi.advanceTimersByTime(10_000)
  expect(node.classList.contains('artboard-anim-hidden')).toBe(false)
  expect(node.style.animation).toBe('')
})

it('an effect started by a click on an object is listed with its name and keeps it until another start is chosen', async () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  const step = { effect: 'fade', duration: 400, delay: 0, trigger: 'click' } as const
  doc.pages[0]!.elements = [
    createText({ id: 'q', text: 'Question' }),
    createText({ id: 'a', text: 'Answer', animation: { ...step, order: 1, clickOn: 'q' } }),
    createText({ id: 'n', text: 'Note', animation: { ...step, order: 2 } }),
  ]
  editor.loadDoc(doc)
  editor.select([])
  recordAnimations()
  const pane = render(AnimatePanel)
  await settled()
  const [note, answer] = [...document.querySelectorAll('.step')]
  expect(note!.textContent).toContain('On click')
  expect(answer!.textContent).toContain('Answer')
  expect(answer!.textContent).toContain('On click of Question')
  expect(answer!.querySelector('button')!.title).toContain('On click of Question')
  // alone in its element's sequence, it has nowhere to move
  const moves = (li: Element) => [...li.querySelectorAll<HTMLButtonElement>('.move')]
  expect([...moves(note!), ...moves(answer!)].every((b) => b.disabled)).toBe(true)

  editor.select(['a'])
  await settled()
  const effect = () => editor.page.elements[1]!.animation!
  expect(document.querySelector('[data-trigger]')!.textContent).toContain('On click of Question')
  expect(document.querySelector('[data-effect]')!.getAttribute('title')).toBe('Entrance: Fade')
  const start = (id: string) =>
    fireEvent.click(document.querySelector(`[data-command="panel.animate.trigger.${id}"]`)!)
  await start('click')
  expect(effect().clickOn).toBe('q')
  await start('auto')
  expect(effect()).toMatchObject({ trigger: 'auto' })
  expect(effect().clickOn).toBeUndefined()
  pane.unmount()
})

it('closing a motion path preview restores the canvas position', async () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages[0]!.elements = [createText({ id: 'moving', x: 10, text: 'Motion' })]
  editor.loadDoc(doc)
  editor.select(['moving'])
  const viewport = document.body.appendChild(document.createElement('div'))
  viewport.className = 'artboard-viewport'
  const node = viewport.appendChild(document.createElement('div'))
  node.dataset.elId = 'moving'
  const pane = render(AnimatePanel)
  await settled()
  vi.useFakeTimers()
  await fireEvent.click(pane.getByRole('button', { name: 'Line right' }))
  pane.unmount()
  expect(editor.page.elements[0]!.x).toBe(10)
  expect(node.style.translate).toBe('')
  expect(node.style.animation).toBe('')
  expect(node.classList.contains('artboard-anim-hidden')).toBe(false)
  vi.advanceTimersByTime(10_000)
  expect(node.style.translate).toBe('')
})

/** a deck with one shape, selected */
function deck(kind: 'deck' | 'site' = 'deck') {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind }
  doc.pages[0]!.elements = [createShape({ id: 's' })]
  editor.loadDoc(doc)
  editor.select(['s'])
}
const effect = () => editor.page.elements[0]!.animation

it("a text's exit offers its split and stagger; a shape's does not", async () => {
  recordAnimations()
  const step = { effect: 'fade-out', duration: 500, delay: 0, trigger: 'auto', order: 0 } as const
  deck()
  editor.page.elements = [
    createText({ id: 'text', text: 'Leave now', animation: { ...step } }),
    createShape({ id: 'shape', animation: { ...step } }),
  ]
  const pane = render(AnimatePanel)
  const params = () =>
    [...document.querySelectorAll<HTMLElement>('[data-param]')].map((n) => n.dataset.param)
  editor.select(['text'])
  await settled()
  expect(params()).toEqual(['split', 'stagger'])
  for (const ids of [['shape'], ['text', 'shape']]) {
    editor.select(ids)
    await settled()
    expect(params()).toEqual([])
  }
  pane.unmount()
})

it('search matches labels and descriptions and picks the effect', async () => {
  recordAnimations()
  deck()
  const pane = render(AnimatePanel)
  await settled()
  const search = pane.getByRole('searchbox', { name: 'Search effects' })
  await fireEvent.input(search, { target: { value: 'wet paper' } })
  flushSync()
  const shown = [...document.querySelectorAll<HTMLElement>('[data-pick-effect]')]
  expect(shown.map((b) => b.dataset.pickEffect)).toEqual(['ink-bleed'])
  expect(shown[0]!.querySelector('.entry-text')!.getAttribute('title')).toBe('Ink bleed')
  expect(shown[0]!.title).toBe('Spreads like watercolor on wet paper.')
  // focusing an entry shows its description beside the preview
  shown[0]!.focus()
  flushSync()
  expect(document.querySelector('[data-motion-description]')!.textContent).toContain(
    'Spreads like watercolor on wet paper.',
  )
  await fireEvent.click(shown[0]!)
  expect(effect()?.effect).toBe('ink-bleed')
  pane.unmount()
})

it('recent effects come first', async () => {
  recordAnimations()
  deck()
  let pane = render(AnimatePanel)
  await settled()
  await fireEvent.click(document.querySelector<HTMLButtonElement>('[data-pick-effect="stamp"]')!)
  pane.unmount()
  pane = render(AnimatePanel)
  await settled()
  await fireEvent.click(document.querySelector('[data-change-effect]')!)
  await settled()
  const first = document.querySelector<HTMLElement>('[data-entry]')!
  expect(first.dataset.recent).toBe('stamp')
  expect(first.closest('section')!.querySelector('h3')!.textContent).toContain('Recently used')
  pane.unmount()
})

it('a parameter change is one undo step and a default is removed', async () => {
  recordAnimations()
  deck()
  const pane = render(AnimatePanel)
  await settled()
  await fireEvent.click(document.querySelector<HTMLButtonElement>('[data-pick-effect="rise"]')!)
  await settled()
  const distance = () =>
    document.querySelector<HTMLInputElement>('[data-param="distance"] input[type="range"]')!
  await fireEvent.change(distance(), { target: { value: '60' } })
  expect(effect()?.params).toEqual({ distance: 60 })
  editor.undo()
  flushSync()
  expect(effect()?.effect).toBe('rise')
  expect(effect()?.params).toBeUndefined()
  await fireEvent.change(distance(), { target: { value: '24' } })
  expect(effect()?.params).toBeUndefined()
  pane.unmount()
})

it('the Animate panel shows the words field for word swap', async () => {
  recordAnimations()
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages[0]!.elements = [createText({ id: 'slot', text: 'Stories' })]
  editor.loadDoc(doc)
  editor.select(['slot'])
  const pane = render(AnimatePanel)
  await settled()
  await fireEvent.click(
    document.querySelector<HTMLButtonElement>('[data-pick-effect="word-swap"]')!,
  )
  await settled()
  const words = document.querySelector<HTMLInputElement>(
    '[data-motion-params="word-swap"] [data-param="words"] input[type="text"]',
  )!
  expect(words).not.toBeNull()
  for (const key of ['swap', 'split', 'stagger'])
    expect(
      document.querySelector(`[data-motion-params="word-swap"] [data-param="${key}"]`),
      key,
    ).not.toBeNull()
  await fireEvent.change(words, { target: { value: ' Ideas|Brands ' } })
  expect(editor.page.elements[0]!.animation?.params).toEqual({ words: 'Ideas|Brands' })
  pane.unmount()
})

/** a deck with one text element that has `animation`, selected */
function textWith(animation: ElementAnimation) {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages[0]!.elements = [{ ...createText({ id: 'slot', text: 'Stories' }), animation }]
  editor.loadDoc(doc)
  editor.select(['slot'])
}
const paramValue = (key: string) =>
  document.querySelector(`[data-param="${key}"] .param-value`)?.textContent

it('the words field is limited to 200 characters', async () => {
  recordAnimations()
  textWith({ effect: 'word-swap', duration: 2400, delay: 0, trigger: 'auto', order: 0 })
  const pane = render(AnimatePanel)
  await settled()
  const words = document.querySelector<HTMLInputElement>('[data-param="words"] input')!
  expect(words.maxLength).toBe(200)
  pane.unmount()
})

it("stagger shows the split's default when absent", async () => {
  recordAnimations()
  textWith({ effect: 'text-rise', duration: 800, delay: 0, trigger: 'auto', order: 0 })
  const pane = render(AnimatePanel)
  await settled()
  expect(paramValue('stagger')).toBe('90 ms')
  for (const [split, ms] of [
    ['word', '60 ms'],
    ['grapheme', '24 ms'],
  ] as const) {
    editor.updateElements(['slot'], (el) => {
      el.animation = { ...el.animation!, split }
    })
    flushSync()
    expect(paramValue('stagger'), split).toBe(ms)
  }
  // the split's default is not stored: choosing it again removes the value
  const stagger = document.querySelector<HTMLInputElement>('[data-param="stagger"] input')!
  await fireEvent.change(stagger, { target: { value: '30' } })
  expect(editor.page.elements[0]!.animation?.params).toEqual({ stagger: 30 })
  await fireEvent.change(stagger, { target: { value: '24' } })
  expect(editor.page.elements[0]!.animation?.params).toBeUndefined()
  pane.unmount()
})

it('word swap edits its words, swap time and split, each as one undo step', async () => {
  recordAnimations()
  textWith({ effect: 'word-swap', duration: 2400, delay: 0, trigger: 'auto', order: 0 })
  const pane = render(AnimatePanel)
  await settled()
  const params = () => editor.page.elements[0]!.animation?.params
  await fireEvent.change(document.querySelector<HTMLInputElement>('[data-param="words"] input')!, {
    target: { value: 'Ideas|Brands' },
  })
  await fireEvent.change(document.querySelector<HTMLInputElement>('[data-param="swap"] input')!, {
    target: { value: '500' },
  })
  expect(paramValue('swap')).toBe('500 ms')
  const split = document.querySelector<HTMLElement>('[data-param="split"]')!
  expect(split.textContent).toContain('Whole word')
  const letters = [...split.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
    b.textContent?.includes('Letter by letter'),
  )!
  await fireEvent.click(letters)
  expect(params()).toEqual({ words: 'Ideas|Brands', swap: 500, split: 'grapheme' })
  expect(paramValue('stagger')).toBe('24 ms')
  editor.undo()
  flushSync()
  expect(params()).toEqual({ words: 'Ideas|Brands', swap: 500 })
  editor.undo()
  flushSync()
  expect(params()).toEqual({ words: 'Ideas|Brands' })
  editor.undo()
  flushSync()
  expect(params()).toBeUndefined()
  expect(editor.page.elements[0]!.animation?.effect).toBe('word-swap')
  pane.unmount()
})

it('the picker lists only effects that allow the chosen trigger', async () => {
  recordAnimations()
  deck('site')
  const pane = render(AnimatePanel)
  await settled()
  const triggers = [...document.querySelectorAll('[data-trigger] button')].map((b) =>
    b.textContent!.trim(),
  )
  expect(triggers).toEqual(['When scrolled into view', 'Loop', 'On hover', 'On scroll'])
  await fireEvent.click(pane.getByRole('button', { name: 'On hover' }))
  flushSync()
  const ids = [...document.querySelectorAll<HTMLElement>('[data-pick-effect]')].map(
    (b) => b.dataset.pickEffect,
  )
  expect(ids).toEqual(expect.arrayContaining(['hover-lift', 'hover-zoom', 'cursor-trail']))
  expect(ids).not.toContain('fade')
  await fireEvent.click(
    document.querySelector<HTMLButtonElement>('[data-pick-effect="hover-lift"]')!,
  )
  expect(effect()).toMatchObject({ effect: 'hover-lift', trigger: 'hover' })
  pane.unmount()
})

it('the transitions picker applies a transition with its thumbnail', async () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  editor.loadDoc(doc)
  editor.select([])
  const pane = render(AnimatePanel)
  await settled()
  const cube = document.querySelector<HTMLButtonElement>('[data-transition="cube"]')!
  expect(cube.querySelector('[data-transition-thumb]')).not.toBeNull()
  await fireEvent.click(cube)
  expect(editor.page.transition?.effect).toBe('cube')
  await fireEvent.click(document.querySelector<HTMLButtonElement>('[data-camera="drift"]')!)
  expect(editor.page.camera).toEqual({ move: 'drift' })
  pane.unmount()
})

it('the panel offers the transition options (docs/spec/motion.md, 9.20)', async () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  editor.loadDoc(doc)
  editor.select([])
  const pane = render(AnimatePanel)
  await settled()
  await fireEvent.click(document.querySelector<HTMLButtonElement>('[data-transition="wipe"]')!)
  await settled()
  const side = document.querySelector<HTMLButtonElement>(
    '[data-motion-params="wipe"] [data-param="from"] [role="combobox"]',
  )!
  expect(side.value).toBe('left')
  pick(side, 'top')
  expect(editor.page.transition).toMatchObject({ effect: 'wipe', params: { from: 'top' } })
  // back to the default: written as nothing
  pick(side, 'left')
  expect(editor.page.transition?.params).toBeUndefined()
  // a transition without options shows none
  await fireEvent.click(document.querySelector<HTMLButtonElement>('[data-transition="cube"]')!)
  await settled()
  expect(document.querySelector('[data-motion-params="cube"]')).toBeNull()
  pane.unmount()
})

it('the Animate panel sets the motion policy as one undo step (docs/spec/motion.md, 9.27)', async () => {
  const doc = { ...createDocument({ width: 1440, height: 900 }), kind: 'site' as const }
  doc.motion = { seed: 'abc' }
  editor.loadDoc(doc)
  editor.select([])
  render(AnimatePanel)
  await settled()
  const choice = (p: string) =>
    document.querySelector<HTMLInputElement>(`[data-motion-policy] input[value="${p}"]`)!
  // a file without a policy follows the system
  expect(choice('system').checked).toBe(true)
  await fireEvent.click(choice('never'))
  expect(editor.doc.motion).toEqual({ seed: 'abc', policy: 'never' })
  await fireEvent.click(choice('hover-only'))
  expect(editor.doc.motion).toEqual({ seed: 'abc', policy: 'hover-only' })
  await fireEvent.click(choice('always'))
  expect(editor.doc.motion?.policy).toBe('always')
  // following the system again writes nothing
  await fireEvent.click(choice('system'))
  expect(editor.doc.motion).toEqual({ seed: 'abc' })
  editor.undo()
  expect(editor.doc.motion?.policy).toBe('always')
})

it('every kind that animates offers the motion policy', async () => {
  for (const kind of ['deck', 'design', 'app'] as const) {
    editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind })
    editor.select([])
    const pane = render(AnimatePanel)
    await settled()
    const values = [
      ...document.querySelectorAll<HTMLInputElement>('[data-motion-policy] input[type="radio"]'),
    ]
    // keeping hover effects comes right after no animation
    expect(values.map((i) => i.value)).toEqual(['never', 'hover-only', 'system', 'always'])
    pane.unmount()
  }
})

it("the sound menu lists none, the common sounds and the document's own", async () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  // a sound of the library the document uses is in the menu too
  doc.pages[0]!.transitionSound = 'gong'
  editor.loadDoc(doc)
  editor.select([])
  const pane = render(AnimatePanel)
  await settled()
  const menu = document.querySelector<HTMLButtonElement>('[data-sound-picker] [data-sound]')!
  // the names load with the menu
  await vi.waitFor(() => expect(shown(menu)).toBe('Gong'))
  const labels = rows(menu).map((o) => o.label)
  expect(labels[0]).toBe('None')
  expect(labels).toHaveLength(COMMON_SFX.length + 3)
  expect(labels.at(-1)).toBe('From a .gladsound file…')
  const names = labels.slice(1, -1) as string[]
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')))
  expect(names).toContain('Cash register')
  // a page with an imported sound shows it as the file's
  editor.mapDocument((d) => {
    d.pages[0]!.transitionSound = { name: 'bell.wav', src: 'data:audio/wav;base64,UklGRg==' }
  })
  await settled()
  expect(shown(menu)).toBe('bell.wav (from the file)')
  pane.unmount()
})

it("a gladsound file becomes a page's sound", async () => {
  editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const })
  editor.select([])
  const pane = render(AnimatePanel)
  await settled()
  const menu = document.querySelector<HTMLButtonElement>('[data-sound-picker] [data-sound]')!
  const choose = (text: string) => {
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementationOnce(function (
      this: HTMLInputElement,
    ) {
      Object.defineProperty(this, 'files', { value: [new File([text], 'blip.gladsound')] })
      this.dispatchEvent(new Event('change'))
    })
    pick(menu, 'file')
  }
  choose('{"format":"gladsound","schema":1,"layers":[{"recipe":"tick"}]}')
  await vi.waitFor(() => expect(editor.page.transitionSound).toBeDefined())
  const sound = editor.page.transitionSound as { name: string; src: string }
  expect(isEffectSound(sound)).toBe(true)
  expect(sound.name).toBe('blip.gladsound')
  expect(sound.src).toMatch(/^data:audio\/wav;base64,UklGR/)
  await settled()
  expect(shown(menu)).toBe('blip.gladsound (from the file)')
  // a damaged one leaves the sound as it was
  choose('{"format":"gladsound"}')
  await settled()
  expect(editor.page.transitionSound).toEqual(sound)
  pane.unmount()
})

it('the preview button plays the chosen sound and picking plays nothing', async () => {
  vi.mocked(previewSound).mockClear()
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages[0]!.elements = [createShape({ id: 's' })]
  editor.loadDoc(doc)
  editor.select([])
  const pane = render(AnimatePanel)
  await settled()
  const preview = () =>
    document.querySelector<HTMLButtonElement>('[data-sound-picker] [data-sound-preview]')!
  expect(preview().disabled).toBe(true)
  const menu = document.querySelector<HTMLButtonElement>('[data-sound-picker] [data-sound]')!
  pick(menu, 'coin')
  expect(editor.page.transitionSound).toBe('coin')
  expect(previewSound).not.toHaveBeenCalled()
  // who made it: the recipe's author
  const credit = () =>
    document.querySelector('[data-sound-picker] [data-sound-credit]')?.textContent
  expect(credit()).toBe('By Claude Opus 5.5 medium')
  pick(menu, 'applause')
  expect(credit()).toBe('By GPT 6.1 Sol xhigh')
  pick(menu, 'coin')
  await fireEvent.click(preview())
  expect(previewSound).toHaveBeenCalledWith('coin')
  // one undo step each, and None removes it
  editor.undo()
  editor.undo()
  editor.undo()
  expect(editor.page.transitionSound).toBeUndefined()
  pane.unmount()

  // an effect's sound, after its duration and delay
  editor.select(['s'])
  const again = render(AnimatePanel)
  await settled()
  await fireEvent.click(document.querySelector<HTMLButtonElement>('[data-pick-effect="fade"]')!)
  await settled()
  const effectMenu = document.querySelector<HTMLButtonElement>('[data-sound-picker] [data-sound]')!
  pick(effectMenu, 'pop')
  expect(editor.page.elements[0]!.animation?.sound).toBe('pop')
  pick(effectMenu, '')
  expect(editor.page.elements[0]!.animation?.sound).toBeUndefined()
  expect(previewSound).toHaveBeenCalledTimes(1)
  again.unmount()
})

/** a video of two scenes with some text, the first with or without its own length */
function videoWithText(advanceAfter?: number) {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
  doc.pages[0]!.elements = [createText({ id: 'title', text: 'Hello there, this is a title' })]
  if (advanceAfter !== undefined) doc.pages[0]!.advanceAfter = advanceAfter
  doc.pages.push({ ...doc.pages[0]!, id: 'second', elements: [], advanceAfter: 4000 })
  editor.loadDoc(doc)
  editor.select([])
  clearToast()
}
/** the toast now (a function, so a reset to null does not narrow it for the compiler) */
const toastNow = () => lastToast()
const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent?.trim() === name,
  )!

it("auto-animate in a video says the scene's new length", async () => {
  videoWithText()
  const pane = render(AnimatePanel)
  await settled()
  await fireEvent.click(button('Auto-animate this scene'))
  const length = editor.page.advanceAfter!
  expect(length).not.toBe(5000)
  expect(toastNow()?.text).toBe(
    `Scene length is now ${new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(length / 1000)} s`,
  )
  // all scenes: the video's new length
  editor.undo()
  clearToast()
  await fireEvent.click(button('Auto-animate all scenes'))
  const total = (editor.doc.pages[0]!.advanceAfter! + 4000) / 1000
  expect(toastNow()?.text).toBe(
    `Video length is now ${new Intl.NumberFormat('en', { maximumFractionDigits: 1 }).format(total)} s`,
  )
  pane.unmount()
})

it('auto-animate that keeps the length says nothing', async () => {
  // a scene with its own length keeps it
  videoWithText(6000)
  const pane = render(AnimatePanel)
  await settled()
  await fireEvent.click(button('Auto-animate this scene'))
  expect(editor.page.advanceAfter).toBe(6000)
  expect(editor.page.transition).toBeDefined()
  expect(toastNow()).toBeNull()
  pane.unmount()
  // a deck has no length to change
  const deck = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  deck.pages[0]!.elements = [createText({ id: 'a', text: 'Hello' })]
  editor.loadDoc(deck)
  editor.select([])
  const again = render(AnimatePanel)
  await settled()
  await fireEvent.click(button('Auto-animate this page'))
  expect(toastNow()).toBeNull()
  again.unmount()
})
