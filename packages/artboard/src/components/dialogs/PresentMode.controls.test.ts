// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The show's keys, toolbar, right-click menu, clicks and Rehearse Timings
// (docs/spec/editors.md, Present and Slide show tools; docs/spec/editors/presentation.md).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage, createShape } from '../../utils/factory'
import { finishDialog, overlays } from '../overlays.svelte'
import { ui } from '../uiState.svelte'
import PresentMode from './PresentMode.svelte'

vi.mock('../../sound/player', () => ({
  createSoundPlayer: () => ({
    muted: false,
    play: () => undefined,
    prepare: () => undefined,
    close: () => undefined,
  }),
}))

// the fly-through in the show: a stand-in that finds a board where the test says
vi.mock(
  '../show/FlyThroughShow.svelte',
  async () => await import('../show/FlyThroughShow.fake.svelte'),
)

let app: ReturnType<typeof mount> | null = null

afterEach(() => {
  if (app) void unmount(app)
  app = null
  ui.presenting = false
  ui.rehearse = false
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

/** a deck of `n` slides, the show started on slide `at` (0-based) */
function present(n: number, at = 0, hidden: number[] = []) {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages = Array.from({ length: n }, (_, i) => ({
    ...createPage(),
    ...(hidden.includes(i) ? { hidden: true } : {}),
  }))
  editor.loadDoc(doc)
  editor.setPageIndex(at)
  ui.presenting = true
  app = mount(PresentMode, { target: document.body.appendChild(document.createElement('div')) })
  flushSync()
}

const shown = () => document.querySelector('.page-count')!.textContent!.trim()
const key = (k: string, init: KeyboardEventInit = {}) => {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: k, ...init }))
  flushSync()
}
const button = (label: string) =>
  document.querySelector<HTMLButtonElement>(`.present-mode [aria-label="${label}"]`)!
const click = (el: Element, init: MouseEventInit = {}) => {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, ...init }))
  flushSync()
}
/** open the show's right-click menu and pick an item by its label */
function menuItem(label: string) {
  document
    .querySelector('.present-mode')!
    .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  flushSync()
  const item = [...document.querySelectorAll<HTMLButtonElement>('[data-show-menu] button')].find(
    (b) => b.textContent!.trim() === label,
  )
  if (!item) throw new Error(`no menu item ${label}`)
  click(item)
}

describe('the show keys', () => {
  it('Left, Up, PageUp and Backspace show the previous slide', () => {
    present(5, 4)
    expect(shown()).toBe('5 / 5')
    for (const [k, want] of [
      ['ArrowLeft', '4 / 5'],
      ['ArrowUp', '3 / 5'],
      ['PageUp', '2 / 5'],
      ['Backspace', '1 / 5'],
    ] as const) {
      key(k)
      expect(shown(), k).toBe(want)
    }
    // the first slide stays the first
    key('ArrowLeft')
    expect(shown()).toBe('1 / 5')
  })

  it('Home shows the first shown slide and End the last, skipping hidden slides', () => {
    present(5, 2, [0, 4])
    key('End')
    expect(shown()).toBe('4 / 5')
    key('Home')
    expect(shown()).toBe('2 / 5')
  })

  it('Right, Down, Space, PageDown and Enter show the next slide', () => {
    present(6)
    for (const [k, want] of [
      ['ArrowRight', '2 / 6'],
      ['ArrowDown', '3 / 6'],
      [' ', '4 / 6'],
      ['PageDown', '5 / 6'],
      ['Enter', '6 / 6'],
    ] as const) {
      key(k)
      expect(shown(), k).toBe(want)
    }
  })

  it('Enter and Space on a focused button press it and do not turn the slide', () => {
    present(3)
    const exit = button('Exit presentation')
    exit.focus()
    for (const k of ['Enter', ' ']) {
      const press = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })
      exit.dispatchEvent(press)
      flushSync()
      // the browser presses the button unless the show took the key
      expect(press.defaultPrevented, k).toBe(false)
      expect(shown(), k).toBe('1 / 3')
    }
  })

  it('Ctrl+L shows the laser dot where the pointer is, and no ink', () => {
    present(2)
    key('l', { ctrlKey: true })
    const ink = document.querySelector<SVGElement>('[data-show-ink]')!
    ink.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 0, clientY: 0 }))
    flushSync()
    expect(document.querySelector('[data-laser]')).not.toBeNull()
    expect(document.querySelector('[data-ink-stroke]')).toBeNull()
    // the laser does not turn the page
    click(document.querySelector('.artboard-tr')!, { clientX: window.innerWidth - 1 })
    expect(shown()).toBe('1 / 2')
    // Ctrl+A puts it away
    key('a', { ctrlKey: true })
    expect(document.querySelector('[data-laser]')).toBeNull()
  })
})

// docs/spec/editors/design-slide-tools.md, Present button and its menu
describe('Loop until Esc', () => {
  const loop = () => editor.mapDocument((d) => (d.show = { loop: true }), { noHistory: true })

  it('a looping show goes from the last slide to the first', async () => {
    vi.useFakeTimers()
    try {
      // the first slide is hidden: the loop starts again at the first one shown
      present(4, 2, [0])
      loop()
      key('ArrowRight')
      expect(shown()).toBe('4 / 4')
      key('ArrowRight')
      expect(shown()).toBe('2 / 4')
      expect(document.querySelector('[data-show-ended]')).toBeNull()
      // a timed show goes round by itself (a slide reads its timing as it comes in)
      editor.mapDocument((d) => d.pages.forEach((p) => (p.advanceAfter = 1_000)), {
        noHistory: true,
      })
      key('ArrowRight')
      expect(shown()).toBe('3 / 4')
      await vi.advanceTimersByTimeAsync(1_100)
      expect(shown()).toBe('4 / 4')
      await vi.advanceTimersByTimeAsync(1_100)
      expect(shown()).toBe('2 / 4')
      // Esc ends it
      key('Escape')
      expect(ui.presenting).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('a show that does not loop ends on the black screen after the last slide', () => {
    present(2, 1)
    key('ArrowRight')
    expect(document.querySelector('[data-show-ended]')).not.toBeNull()
  })

  it('a looping show of one slide stays on it until Esc', async () => {
    vi.useFakeTimers()
    try {
      present(1)
      loop()
      editor.mapDocument((d) => (d.pages[0]!.advanceAfter = 1_000), { noHistory: true })
      key('ArrowRight')
      await vi.advanceTimersByTimeAsync(3_000)
      expect(shown()).toBe('1 / 1')
      expect(document.querySelector('[data-show-ended]')).toBeNull()
      expect(ui.presenting).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('a looping show of one slide timed at 0 s waits without polling', async () => {
    vi.useFakeTimers()
    try {
      present(1)
      loop()
      editor.mapDocument((d) => (d.pages[0]!.advanceAfter = 0), { noHistory: true })
      key('ArrowRight')
      const timers = vi.spyOn(window, 'setTimeout')
      await vi.advanceTimersByTimeAsync(1_000)
      expect(timers.mock.calls.filter(([, ms]) => !ms).length).toBeLessThan(5)
      expect(shown()).toBe('1 / 1')
    } finally {
      vi.useRealTimers()
    }
  })

  it('a looping show of one slide timed at 0 s does not poll while blanked', async () => {
    vi.useFakeTimers()
    try {
      // timed and looping before the show starts (review presenter-swap r2)
      const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
      doc.pages = [{ ...createPage(), advanceAfter: 0 }]
      doc.show = { loop: true }
      editor.loadDoc(doc)
      ui.presenting = true
      const timers = vi.spyOn(window, 'setTimeout')
      app = mount(PresentMode, { target: document.body.appendChild(document.createElement('div')) })
      flushSync()
      key('b')
      await vi.advanceTimersByTimeAsync(1_000)
      expect(timers.mock.calls.filter(([, ms]) => !ms).length).toBeLessThan(5)
      expect(shown()).toBe('1 / 1')
    } finally {
      vi.useRealTimers()
    }
  })

  it('Alt+F5 opens the presenter view of a deck without a kind', () => {
    present(3, 1)
    editor.mapDocument((d) => delete d.kind, { noHistory: true })
    flushSync()
    key('F5', { altKey: true })
    expect(ui.presenter).toBe(true)
    ui.presenter = false
  })

  it('Alt+F5 while rehearsing keeps the rehearsal and asks nothing over the show', () => {
    ui.rehearse = true
    present(3, 1)
    key('F5', { altKey: true })
    expect(ui.presenter).toBe(false)
    expect(ui.presenting).toBe(true)
    expect(document.querySelector('[data-rehearse-timer]')).not.toBeNull()
    expect(document.body.textContent).not.toContain('Keep the new slide timings?')
  })

  it('Rehearse Timings goes round a looping show once', () => {
    ui.rehearse = true
    present(2, 1)
    loop()
    key('ArrowRight')
    expect(document.querySelector('[data-show-ended]')).not.toBeNull()
  })

  it('Alt+F5 hands a looping custom show to the presenter view', () => {
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
    doc.pages = [0, 1, 2, 3].map(() => createPage())
    doc.customShows = [{ id: 'cs', name: 'Two', pages: [doc.pages[1]!.id, doc.pages[3]!.id] }]
    doc.show = { loop: true }
    editor.loadDoc(doc)
    ui.customShow = 'cs'
    ui.presenting = true
    app = mount(PresentMode, { target: document.body.appendChild(document.createElement('div')) })
    flushSync()
    // the show's second slide: the deck's fourth
    key('ArrowRight')
    key('F5', { altKey: true })
    void unmount(app)
    app = null
    flushSync()
    expect(ui.presenter).toBe(true)
    expect(ui.customShow).toBe('cs')
    expect(editor.pageIndex).toBe(3)
    ui.presenter = false
    ui.customShow = null
  })
})

describe('the mouse wheel', () => {
  /** one wheel event on the show, `gap` ms after the one before (a new gesture when 250 or more) */
  let clock = 0
  const wheel = (deltaY: number, init: WheelEventInit = {}, gap = 400) => {
    vi.spyOn(performance, 'now').mockReturnValue((clock += gap))
    const e = new WheelEvent('wheel', { deltaY, bubbles: true, ...init })
    document.querySelector('.present-mode')!.dispatchEvent(e)
    flushSync()
  }

  it('wheel down shows the next slide and wheel up the previous one, a step per gesture', () => {
    present(4)
    wheel(100)
    expect(shown()).toBe('2 / 4')
    // the rest of a fast spin does nothing
    for (let i = 0; i < 10; i++) wheel(100, {}, 30)
    expect(shown()).toBe('2 / 4')
    wheel(100)
    expect(shown()).toBe('3 / 4')
    wheel(-100)
    wheel(-100, {}, 30)
    expect(shown()).toBe('2 / 4')
    // the first slide stays the first
    wheel(-100)
    wheel(-100)
    expect(shown()).toBe('1 / 4')
  })

  it('wheel down plays a click build before the next slide, as the keys do', () => {
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
    const build = createShape({
      animation: { effect: 'fade', duration: 100, delay: 0, trigger: 'click', order: 1 },
    })
    doc.pages = [{ ...createPage(), elements: [build] }, createPage()]
    editor.loadDoc(doc)
    editor.setPageIndex(0)
    ui.presenting = true
    app = mount(PresentMode, { target: document.body.appendChild(document.createElement('div')) })
    flushSync()
    wheel(100)
    expect(shown()).toBe('1 / 2')
    wheel(100)
    expect(shown()).toBe('2 / 2')
  })

  it('a horizontal wheel and Ctrl or Cmd with the wheel do not turn the slide', () => {
    present(3)
    wheel(0, { deltaX: 200 })
    wheel(200, { ctrlKey: true })
    wheel(200, { metaKey: true })
    expect(shown()).toBe('1 / 3')
  })

  it('the wheel brings a blanked screen back before it moves on, and waits while the menu is open', () => {
    present(3)
    key('b')
    expect(document.querySelector('[data-show-screen="black"]')).not.toBeNull()
    wheel(100)
    expect(document.querySelector('[data-show-screen]')).toBeNull()
    expect(shown()).toBe('1 / 3')
    document
      .querySelector('.present-mode')!
      .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    flushSync()
    wheel(100)
    expect(shown()).toBe('1 / 3')
    key('Escape')
    wheel(100)
    expect(shown()).toBe('2 / 3')
  })
})

it("the show's right-click menu takes the focus, its rows the arrow keys, and Escape closes it", () => {
  present(3)
  document
    .querySelector('.present-mode')!
    .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  flushSync()
  const menu = document.querySelector<HTMLElement>('[data-show-menu]')!
  expect(document.activeElement).toBe(menu)
  const press = (k: string) => {
    const init = { key: k, bubbles: true, cancelable: true }
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', init))
    flushSync()
  }
  press('ArrowDown')
  expect(document.activeElement).toBe(menu.querySelector('button:not(:disabled)'))
  press('Escape')
  expect(document.querySelector('[data-show-menu]')).toBeNull()
  expect(ui.presenting).toBe(true)
})

describe('the show toolbar', () => {
  it('Previous page and Next page turn the slides; Exit presentation ends the show there', () => {
    present(3)
    expect(button('Previous page').disabled).toBe(true)
    click(button('Next page'))
    click(button('Next page'))
    expect(shown()).toBe('3 / 3')
    click(button('Previous page'))
    expect(shown()).toBe('2 / 3')
    click(button('Exit presentation'))
    expect(ui.presenting).toBe(false)
    // the editor follows to where the talk ended
    expect(editor.pageIndex).toBe(1)
  })

  it('the pen, laser and black screen buttons switch the tools and blank the screen', () => {
    present(2)
    const pen = button('Pen')
    click(pen)
    expect(pen.getAttribute('aria-pressed')).toBe('true')
    // with the pen, a click on the slide draws, it does not turn the page
    click(document.querySelector('.artboard-tr')!, { clientX: window.innerWidth - 1 })
    expect(shown()).toBe('1 / 2')
    const laser = button('Laser pointer')
    click(laser)
    expect(laser.getAttribute('aria-pressed')).toBe('true')
    expect(pen.getAttribute('aria-pressed')).toBe('false')
    click(laser)
    expect(laser.getAttribute('aria-pressed')).toBe('false')
    click(button('Black screen'))
    expect(document.querySelector('[data-show-screen="black"]')).not.toBeNull()
    click(button('Black screen'))
    expect(document.querySelector('[data-show-screen]')).toBeNull()
  })
})

describe('ink when the show ends', () => {
  /** draws a line on the slide shown, 1920 × 1080 in a 960 × 540 window */
  function draw() {
    const ink = document.querySelector<SVGSVGElement>('.present-mode [data-show-ink]')!
    ink.setPointerCapture = () => undefined
    ink.getBoundingClientRect = () => new DOMRect(0, 0, 960, 540)
    for (const [type, clientX] of [
      ['pointerdown', 10],
      ['pointermove', 60],
      ['pointerup', 60],
    ] as const)
      ink.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, clientY: 20 }))
    flushSync()
  }

  it('the pen and the highlighter are kept on their slides in one undo step', async () => {
    present(2)
    key('p', { ctrlKey: true })
    draw()
    key('End')
    click(button('Highlighter'))
    draw()
    click(button('Exit presentation'))
    await vi.waitFor(() => expect(overlays.dialog?.title).toBe('Keep your ink annotations?'))
    finishDialog('keep')
    await vi.waitFor(() => expect(editor.doc.pages[0]!.elements).toHaveLength(1))
    expect(editor.doc.pages[0]!.elements[0]).toMatchObject({
      type: 'shape',
      ink: true,
      name: 'Ink',
      x: 20,
      y: 40,
      width: 100,
      opacity: 1,
    })
    expect(editor.doc.pages[1]!.elements).toMatchObject([
      { ink: true, name: 'Highlighter', stroke: '#ffff00', opacity: 0.45 },
    ])
    editor.undo()
    expect(editor.doc.pages.map((p) => p.elements.length)).toEqual([0, 0])
  })

  it('ink that is not kept, or was erased, leaves the slides alone', async () => {
    present(1)
    key('p', { ctrlKey: true })
    draw()
    click(button('Exit presentation'))
    await vi.waitFor(() => expect(overlays.dialog?.title).toBe('Keep your ink annotations?'))
    finishDialog('discard')
    // a spy of an earlier test leaves a fake setTimeout behind: microtasks only
    for (let i = 0; i < 9; i++) await Promise.resolve()
    expect(editor.doc.pages[0]!.elements).toEqual([])
    void unmount(app!)
    present(1)
    key('p', { ctrlKey: true })
    draw()
    key('e')
    click(button('Exit presentation'))
    expect(overlays.dialog).toBeNull()
  })
})

describe('clicks on the slide', () => {
  it('a click anywhere moves on', () => {
    present(3)
    click(document.querySelector('.artboard-tr')!, { clientX: window.innerWidth - 1 })
    expect(shown()).toBe('2 / 3')
    // the left edge, once a "back" zone, moves on too
    click(document.querySelector('.artboard-tr')!, { clientX: 1 })
    expect(shown()).toBe('3 / 3')
  })

  it('a click on a blanked screen only brings the slide back', () => {
    present(2)
    key('w')
    expect(document.querySelector('[data-show-screen="white"]')).not.toBeNull()
    click(document.querySelector('.artboard-tr')!, { clientX: window.innerWidth - 1 })
    expect(document.querySelector('[data-show-screen]')).toBeNull()
    expect(shown()).toBe('1 / 2')
  })

  it('a click on another board in the show flies there and Previous comes back', async () => {
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
    doc.pages = Array.from({ length: 5 }, () => createPage())
    doc.flyThrough = { kind: 'canvas' }
    const w = window as unknown as { __fakeBoard?: number | null; __fakeMoves?: number[][] }
    w.__fakeMoves = []
    editor.loadDoc(doc)
    editor.setPageIndex(0)
    ui.presenting = true
    app = mount(PresentMode, { target: document.body.appendChild(document.createElement('div')) })
    flushSync()
    // the fly-through loads with import(): the first move it plays shows it is there
    w.__fakeBoard = null
    await vi.waitFor(() => {
      key('End')
      key('Home')
      expect(w.__fakeMoves!.length).toBeGreaterThan(0)
    })
    w.__fakeMoves = []
    // a board under the pointer: it flies there, past the slides between
    w.__fakeBoard = 3
    click(document.querySelector('.artboard-tr')!)
    expect(shown()).toBe('4 / 5')
    w.__fakeBoard = 1
    click(document.querySelector('.artboard-tr')!)
    expect(shown()).toBe('2 / 5')
    expect(w.__fakeMoves).toEqual([
      [0, 3],
      [3, 1],
    ])
    // Previous comes back along the boards visited, then steps as usual
    key('ArrowLeft')
    expect(shown()).toBe('4 / 5')
    key('ArrowLeft')
    expect(shown()).toBe('1 / 5')
    // no board under the pointer: a click moves on
    w.__fakeBoard = null
    click(document.querySelector('.artboard-tr')!)
    expect(shown()).toBe('2 / 5')
  })

  it('a slide-step link in the show goes where the keys would', () => {
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
    const steps = ['last', 'first', 'next', 'first', 'previous'] as const
    doc.pages = steps.map((show, i) => ({
      ...createPage(),
      ...(i === 3 ? { hidden: true } : {}),
      elements: [{ ...createShape({ width: 100, height: 100 }), link: { show } }],
    }))
    editor.loadDoc(doc)
    editor.setPageIndex(0)
    ui.presenting = true
    app = mount(PresentMode, { target: document.body.appendChild(document.createElement('div')) })
    flushSync()
    const follow = () => click(document.querySelector('[data-link-show]')!)
    // 1 → last (5); 5 → previous, past the hidden 4 (3); 3 → next, past it again (5)
    follow()
    expect(shown()).toBe('5 / 5')
    follow()
    expect(shown()).toBe('3 / 5')
    follow()
    expect(shown()).toBe('5 / 5')
  })

  it('a Last Slide Viewed link goes back to the slide before, an End Show link ends the show', () => {
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
    doc.pages = (['last-viewed', 'next', 'last-viewed', 'end'] as const).map((show) => ({
      ...createPage(),
      elements: [{ ...createShape({ width: 100, height: 100 }), link: { show } }],
    }))
    editor.loadDoc(doc)
    editor.setPageIndex(0)
    ui.presenting = true
    app = mount(PresentMode, { target: document.body.appendChild(document.createElement('div')) })
    flushSync()
    const follow = () => click(document.querySelector('[data-link-show]')!)
    // no slide was viewed before the first
    follow()
    expect(shown()).toBe('1 / 4')
    key('End')
    key('p')
    expect(shown()).toBe('3 / 4')
    follow()
    expect(shown()).toBe('4 / 4')
    follow()
    expect(ui.presenting).toBe(false)
  })
})

describe("PowerPoint's letter keys", () => {
  it('N and P move like the arrows; with Ctrl they do nothing', () => {
    present(3)
    key('n')
    expect(shown()).toBe('2 / 3')
    key('n', { ctrlKey: true })
    expect(shown()).toBe('2 / 3')
    key('p')
    expect(shown()).toBe('1 / 3')
  })

  it('S pauses an automatic show and resumes it', async () => {
    vi.useFakeTimers()
    try {
      present(3)
      editor.mapDocument((d) => d.pages.forEach((p) => (p.advanceAfter = 1_000)), {
        noHistory: true,
      })
      // the next slide reads its timing as it comes in
      key('n')
      key('s')
      await vi.advanceTimersByTimeAsync(3_000)
      expect(shown()).toBe('2 / 3')
      key('+')
      await vi.advanceTimersByTimeAsync(2_100)
      expect(shown()).toBe('3 / 3')
    } finally {
      vi.useRealTimers()
    }
  })

  it('H shows the hidden slide after this one', () => {
    present(4, 0, [1])
    key('h')
    expect(shown()).toBe('2 / 4')
    // slide 3 is not hidden: H does nothing
    key('h')
    expect(shown()).toBe('2 / 4')
    key('ArrowRight')
    expect(shown()).toBe('3 / 4')
  })

  it('Alt+F5 in the show opens the presenter view at the slide on show', () => {
    present(3, 1)
    key('F5', { altKey: true })
    expect(ui.presenting).toBe(false)
    expect(ui.presenter).toBe(true)
    expect(editor.pageIndex).toBe(1)
    ui.presenter = false
  })
})

describe('the show menu', () => {
  it('Next and Previous turn the slides', () => {
    present(3)
    menuItem('Next')
    menuItem('Next')
    expect(shown()).toBe('3 / 3')
    menuItem('Previous')
    expect(shown()).toBe('2 / 3')
    expect(document.querySelector('[data-show-menu]')).toBeNull()
  })

  it('Black screen and White screen blank the slide, and the menu brings it back', () => {
    present(3, 1)
    menuItem('Black screen')
    expect(document.querySelector('[data-show-screen="black"]')?.classList.contains('black')).toBe(
      true,
    )
    menuItem('Unblack screen')
    expect(document.querySelector('[data-show-screen]')).toBeNull()
    expect(shown()).toBe('2 / 3')
    menuItem('White screen')
    expect(document.querySelector('[data-show-screen="white"]')?.classList.contains('black')).toBe(
      false,
    )
    menuItem('Unwhite screen')
    expect(document.querySelector('[data-show-screen]')).toBeNull()
    expect(shown()).toBe('2 / 3')
    menuItem('Black screen')
    click(document.querySelector('[data-show-screen="black"]')!)
    expect(document.querySelector('[data-show-screen]')).toBeNull()
    expect(shown()).toBe('2 / 3')
    click(document.querySelector('.present-mode')!, { clientX: window.innerWidth - 1 })
    expect(shown()).toBe('3 / 3')
  })

  it('End Show ends the show on the slide shown', () => {
    present(3)
    key('ArrowRight')
    menuItem('End Show')
    expect(ui.presenting).toBe(false)
    expect(editor.pageIndex).toBe(1)
  })
})

describe('Rehearse Timings', () => {
  it('Keep writes each slide its rehearsed time, rounded to 0.1 s', async () => {
    let now = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    ui.rehearse = true
    present(3)
    now += 2_340
    key('ArrowRight')
    now += 5_010
    key('ArrowRight')
    now += 1_000
    key('Escape')
    expect(overlays.dialog?.title).toBe('Keep the new slide timings?')
    finishDialog('keep')
    await Promise.resolve()
    expect(editor.doc.pages.map((p) => p.advanceAfter)).toEqual([2_300, 5_000, 1_000])
    // one undo step brings the old timings back
    editor.undo()
    expect(editor.doc.pages.map((p) => p.advanceAfter)).toEqual([undefined, undefined, undefined])
  })

  it("Don't keep leaves the slides untimed", async () => {
    let now = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    ui.rehearse = true
    present(2)
    now += 3_000
    key('Escape')
    finishDialog('discard')
    await Promise.resolve()
    expect(editor.doc.pages.map((p) => p.advanceAfter)).toEqual([undefined, undefined])
  })
})

// docs/spec/editors/presentation.md, Presenter view (Starting from Present, Focus)
describe('the show and the page', () => {
  afterEach(() => {
    Reflect.deleteProperty(document.documentElement, 'requestFullscreen')
    Reflect.deleteProperty(document, 'fullscreenElement')
    Reflect.deleteProperty(document, 'exitFullscreen')
    ui.presenter = false
  })

  it('Present puts the whole page full screen and Alt+F5 keeps it', () => {
    const full = vi.fn(() => Promise.resolve())
    document.documentElement.requestFullscreen = full
    const exit = vi.fn(() => Promise.resolve())
    document.exitFullscreen = exit
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    present(3, 1)
    expect(full).toHaveBeenCalledTimes(1)
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      value: document.documentElement,
    })
    // the hand-off asks for no full screen and leaves none: the key press opens the window
    key('F5', { altKey: true })
    expect(ui.presenter).toBe(true)
    expect(full).toHaveBeenCalledTimes(1)
    expect(exit).not.toHaveBeenCalled()
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('a show ended before the browser put it full screen leaves full screen when it comes', async () => {
    let arrive = () => {}
    document.documentElement.requestFullscreen = () =>
      new Promise<void>((resolve) => (arrive = resolve))
    const exit = vi.fn(() => Promise.resolve())
    document.exitFullscreen = exit
    const land = async () => {
      arrive()
      for (let i = 0; i < 5; i++) await Promise.resolve()
    }
    present(3)
    await land()
    expect(exit).not.toHaveBeenCalled()
    key('Escape')
    present(3)
    key('Escape')
    expect(ui.presenting).toBe(false)
    expect(exit).not.toHaveBeenCalled()
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      value: document.documentElement,
    })
    await land()
    expect(exit).toHaveBeenCalledTimes(1)
  })

  it('the show takes the keys from a field that had the focus', () => {
    const notes = document.body.appendChild(document.createElement('textarea'))
    notes.focus()
    present(3)
    expect(document.activeElement).not.toBe(notes)
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    )
    flushSync()
    expect(shown()).toBe('2 / 3')
    expect(notes.value).toBe('')
  })
})
