// SPDX-License-Identifier: Apache-2.0
/// <reference types="node" />
import { describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { platformShortcuts } from '@gladoffice/i18n'
import { SoundOutputError } from '@gladoffice/platform/sound-output'
import {
  CLIP_MIME,
  MUSICXML_CLIP_MIME,
  clipFromMusicXml,
  newScore,
  parseMusicFile,
  parseClip,
  type MusicDoc,
} from '@gladoffice/music-core'
import type { MusicController } from '../src/controller.svelte'
import { sungNotes } from '../src/lyrics'
import { Player } from '../src/player.svelte'
import { en, type MusicStrings } from '../src/strings'
import { open, score, setupEditor, unmountAll } from './editor-open'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
const musicCss = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../src/music.css'),
  'utf8',
)

// Keep the real layout and SVG drawing; jsdom supplies neither fonts nor canvas metrics.
vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  loadNotationFont: async () => {},
}))

setupEditor()

describe('music editor interaction fixes', () => {
  it('the master tab turns gentle compression off and on and sets its amount', async () => {
    const { host, controller, button } = await open()
    button(en.master).click()
    flushSync()
    const toggle = () =>
      [...host.querySelectorAll<HTMLLabelElement>('label.music-check')]
        .find((label) => label.textContent?.includes(en.compression))!
        .querySelector('input')!
    const amount = () =>
      [...host.querySelectorAll<HTMLLabelElement>('label.music-field')]
        .find((label) => label.textContent?.includes(en.compressionAmount))
        ?.querySelector('input')
    // on by default, stored nowhere
    expect(toggle().checked).toBe(true)
    expect(controller.doc.master.compression).toBeUndefined()
    toggle().click()
    flushSync()
    expect(controller.doc.master.compression).toBe(0)
    expect(amount()).toBeUndefined()
    toggle().click()
    flushSync()
    expect(controller.doc.master.compression).toBeUndefined()
    const slider = amount()!
    slider.value = '0.5'
    slider.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
    expect(controller.doc.master.compression).toBe(0.5)
  })

  // docs/spec/accessibility.md, Keyboard › Composite widgets
  it('the panel tabs take the arrow keys and Tab enters the tab list once', async () => {
    const { host } = await open()
    const tabs = () => [...host.querySelectorAll<HTMLElement>('.music-tablist [role="tab"]')]
    expect(tabs().map((tab) => tab.tabIndex)).toEqual([0, -1, -1, -1])
    tabs()[0]!.focus()
    tabs()[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    expect(document.activeElement).toBe(tabs()[1])
    tabs()[1]!.click()
    flushSync()
    expect(tabs().map((tab) => tab.tabIndex)).toEqual([-1, 0, -1, -1])
  })

  it('render errors follow the current dictionary and clear after correcting settings', async () => {
    vi.stubGlobal(
      'AudioContext',
      class {
        state = 'running'
        close() {}
      },
    )
    const player = new Player()
    try {
      const { host, controller, update, button } = await open(score(), player)
      const broken = score()
      // a tempo out of range plays clamped; only one that is not a number cannot play
      broken.global.bpm = Number.NaN
      player.render(broken, 0)
      button(en.play).click()
      await vi.waitFor(() =>
        expect(host.querySelector('.music-message')?.textContent).toContain('Correct'),
      )
      const strings = { ...en, renderInvalidSettings: 'Correct settings in the current language.' }
      update({ strings })
      flushSync()
      expect(host.querySelector('.music-message')?.textContent).toBe(strings.renderInvalidSettings)
      player.render(controller.doc, 0)
      await vi.waitFor(() => expect(player.rendering).toBe(false))
      expect(host.querySelector('.music-message')).toBeNull()
    } finally {
      player.dispose()
    }
  })

  it('auto-only scores show their accompaniment staves', async () => {
    const doc = newScore()
    doc.tracks = doc.tracks.filter((track) => track.kind === 'auto')
    const { host, button } = await open(doc)
    await vi.waitFor(() => expect(host.querySelector('.music-system svg')).not.toBeNull())
    expect(host.querySelector('[data-accompaniment]')).not.toBeNull()
    // the toggle hides them
    button(en.showAccompanimentTooltip).click()
    flushSync()
    await vi.waitFor(() => expect(host.querySelector('.music-system')).toBeNull())
  })

  it('transposes selected notes by an octave with Ctrl or Command arrows', async () => {
    const { controller, key } = await open()
    controller.select({ section: controller.doc.sections[0]!.id, bar: 1, note: 1 })
    flushSync()
    key('ArrowUp', { ctrlKey: true })
    expect(controller.selected().map((a) => controller.event(a)?.pitch)).toEqual([72])
    key('ArrowDown', { metaKey: true })
    expect(controller.selected().map((a) => controller.event(a)?.pitch)).toEqual([60])
  })

  it("a move out of the instrument's range is refused with a message", async () => {
    const { controller, key, host } = await open()
    controller.select({ section: controller.doc.sections[0]!.id, bar: 1, note: 1 })
    flushSync()
    for (let i = 0; i < 4; i++) key('ArrowUp', { ctrlKey: true })
    const pitch = () => controller.selected().map((a) => controller.event(a)?.pitch)
    expect(pitch()).toEqual([108])
    expect(host.querySelector('.music-message')).toBeNull()
    key('ArrowUp', { ctrlKey: true })
    expect(pitch()).toEqual([108])
    expect(host.querySelector('.music-message')?.textContent).toBe(en.pitchOutOfRange)
    // the refused move left no undo step
    controller.undo()
    expect(pitch()).toEqual([96])
  })

  it('the tempo field refuses a value out of range, names the limits and shows the tempo in use', async () => {
    const { controller, host } = await open()
    const field = host.querySelector<HTMLInputElement>(`input[aria-label="${en.tempo}"]`)!
    const before = controller.doc.global.bpm
    for (const value of ['999', '5', '']) {
      field.value = value
      field.dispatchEvent(new Event('change', { bubbles: true }))
      flushSync()
      expect(controller.doc.global.bpm).toBe(before)
      expect(field.value).toBe(String(before))
      expect(host.querySelector('.music-message')?.textContent).toBe(
        'Tempo must be between 20 and 300.',
      )
    }
    field.value = '150'
    field.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
    expect(controller.doc.global.bpm).toBe(150)
    expect(host.querySelector('.music-message')).toBeNull()
  })

  it('doubling the note values of selected notes leaves nothing selected', async () => {
    const { controller, host, button } = await open()
    const section = controller.doc.sections[0]!.id
    // only the bar's last note, F: doubled it lands in the second new bar, C and D do not
    controller.select({ section, bar: 1, note: 4 })
    flushSync()
    button(en.transpose).click()
    flushSync()
    const dialog = await vi.waitFor(
      () => {
        const found = host.querySelector<HTMLElement>('.music-transpose')
        if (!found?.querySelector('[data-stretch]:not([disabled])'))
          throw new Error('the Transpose dialog is not ready yet')
        return found
      },
      { timeout: 15_000 },
    )
    flushSync(() => dialog.querySelector<HTMLButtonElement>('[data-stretch="2"]')!.click())
    // the selection's bar alone: one bar became two
    expect(controller.doc.sections[0]!.bars).toHaveLength(4)
    expect(controller.selection).toBeNull()
    expect(host.querySelectorAll('.music-bar-number[aria-pressed="true"]')).toHaveLength(0)
  })

  it("the tempo field scales the written tempos with the song's tempo as one undo step", async () => {
    const { controller, host } = await open()
    const section = controller.doc.sections[0]!.id
    const bpm = controller.doc.global.bpm
    controller.apply([
      { op: 'setBar', section, bar: 2, tempo: Math.round(bpm / 2) },
      { op: 'setBar', section, bar: 3, ramp: { bpm: bpm * 2, bars: 1 } },
    ])
    const field = host.querySelector<HTMLInputElement>(`input[aria-label="${en.tempo}"]`)!
    field.value = String(bpm * 1.5)
    field.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
    const bars = () => controller.doc.sections[0]!.bars
    expect(controller.doc.global.bpm).toBe(bpm * 1.5)
    expect(bars()[1]!.tempo).toBe(Math.round(Math.round(bpm / 2) * 1.5))
    expect(bars()[2]!.ramp!.bpm).toBe(Math.min(300, bpm * 3))
    controller.undo()
    expect(controller.doc.global.bpm).toBe(bpm)
    expect(bars()[1]!.tempo).toBe(Math.round(bpm / 2))
    expect(bars()[2]!.ramp!.bpm).toBe(bpm * 2)
  })

  it('bar toolbar actions use the selected bar and disable without a selection', async () => {
    for (const action of [en.deleteBar, en.duplicateBar, en.addBarAfter]) {
      const { controller, pick, button, key } = await open()
      expect(button(action).disabled).toBe(true)
      pick(0)
      expect(button(action).disabled).toBe(false)
      button(action).click()
      flushSync()
      expect(
        controller.doc.sections[0]!.bars.map((b) => b.notes.melody?.[0]?.pitch ?? null),
      ).toEqual(
        action === en.deleteBar
          ? [64, 67]
          : action === en.duplicateBar
            ? [60, 60, 64, 67]
            : [60, null, 64, 67],
      )
      key('Escape')
      expect(button(action).disabled).toBe(true)
    }
  })

  it("the toolbar's bar commands act on the whole selected range and keep a selection", async () => {
    const { controller, pick, button, host } = await open()
    const firsts = () =>
      controller.doc.sections[0]!.bars.map((b) => b.notes.melody?.[0]?.pitch ?? null)
    // the bar numbers as drawn: a new system draws on a later frame
    const selectedBars = async () => {
      await vi.waitFor(() =>
        expect(host.querySelectorAll('.music-bar-number')).toHaveLength(firsts().length),
      )
      return [...host.querySelectorAll('.music-bar-number')].flatMap((b, i) =>
        b.getAttribute('aria-pressed') === 'true' ? [i] : [],
      )
    }
    const shiftPick = (index: number) => {
      const number = host.querySelectorAll<HTMLButtonElement>('.music-bar-number')[index]!
      number.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
      flushSync()
    }
    const run = (label: string) => {
      button(label).click()
      flushSync()
    }
    pick(0)
    shiftPick(1)
    run(en.duplicateBar)
    expect(firsts()).toEqual([60, 64, 60, 64, 67])
    // the copies are selected
    expect(await selectedBars()).toEqual([2, 3])
    // one undo step
    controller.undo()
    expect(firsts()).toEqual([60, 64, 67])
    controller.redo()
    run(en.deleteBar)
    expect(firsts()).toEqual([60, 64, 67])
    // the bar that took the range's place
    expect(await selectedBars()).toEqual([2])
    pick(0)
    shiftPick(1)
    run(en.addBarAfter)
    expect(firsts()).toEqual([60, 64, null, null, 67])
    expect(await selectedBars()).toEqual([2, 3])
    // deleting the end of the score keeps the last bar selected
    pick(4)
    run(en.deleteBar)
    expect(firsts()).toEqual([60, 64, null, null])
    expect(await selectedBars()).toEqual([3])
  })

  it('Delete clears the selected bars as cut does, without copying', async () => {
    const { controller, pick, host, key } = await open()
    const copied = vi.fn()
    host.addEventListener('copy', copied)
    pick(0)
    host
      .querySelectorAll<HTMLButtonElement>('.music-bar-number')[1]!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    flushSync()
    for (const name of ['Delete', 'Backspace']) {
      key(name)
      const bars = controller.doc.sections[0]!.bars
      expect(bars).toHaveLength(3)
      expect(
        bars.slice(0, 2).every((b) => (b.notes.melody ?? []).every((e) => e.pitch === null)),
      ).toBe(true)
      expect(bars[2]!.notes.melody?.[0]?.pitch).toBe(67)
      controller.undo()
      flushSync()
    }
    expect(copied).not.toHaveBeenCalled()
    // the bars stay selected
    expect(host.querySelectorAll('.music-bar-number[aria-pressed="true"]')).toHaveLength(2)
  })

  it('a pointer click on a palette button gives focus back to the score, a keyboard press keeps it', async () => {
    const { surface, host, controller, key } = await open()
    const half = host.querySelector<HTMLButtonElement>(`button[aria-label="${en.durHalf}"]`)!
    half.focus()
    half.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    flushSync()
    await Promise.resolve()
    expect(document.activeElement).toBe(surface)
    // the note keys work at once: the first event becomes a G
    key('g')
    expect(controller.doc.sections[0]!.bars[0]!.notes.melody![0]!.pitch! % 12).toBe(7)
    // a keyboard press (detail 0) keeps focus on the button
    const quarter = host.querySelector<HTMLButtonElement>(`button[aria-label="${en.durQuarter}"]`)!
    quarter.focus()
    quarter.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }))
    flushSync()
    await Promise.resolve()
    expect(document.activeElement).toBe(quarter)
  })

  it('Ctrl or Command A selects every bar', async () => {
    const { key, host } = await open()
    for (const [name, options] of [
      ['a', { ctrlKey: true }],
      ['a', { metaKey: true }],
      // a Russian layout, by the key's place
      ['ф', { ctrlKey: true, code: 'KeyA' }],
    ] as const) {
      key('Escape')
      const event = key(name, options)
      expect(event.defaultPrevented).toBe(true)
      expect(
        [...host.querySelectorAll('.music-bar-number')].map((b) => b.getAttribute('aria-pressed')),
      ).toEqual(['true', 'true', 'true'])
    }
  })

  it('music status bar zoom group reads zoom out, slider, zoom in, percentage and Fit width (up to 100 %), selected', async () => {
    const { host, key, resize } = await open()
    // the zoom group loads after the editor's first open
    await vi.waitFor(() =>
      expect(host.querySelector('.music-status [data-zoom-group]')).not.toBeNull(),
    )
    const group = host.querySelector<HTMLElement>('.music-status [data-zoom-group]')!
    const controls = [...group.querySelectorAll<HTMLElement>('button, [role="slider"]')]
    expect(controls.map((c) => c.getAttribute('aria-label'))).toEqual([
      'Zoom out',
      'Zoom',
      'Zoom in',
      expect.stringMatching(/^Zoom level \d+%$/),
      'Fit width (up to 100 %)',
    ])
    const fit = controls[4]!
    expect(fit.title).toBe('Fit width (up to 100 %) (Ctrl+0)')
    const percent = () => group.querySelector('[data-zoom-percent]')!.textContent!.trim()
    const paper = () => host.querySelector<HTMLElement>('.music-paper')!.style.zoom
    // a score opens with Fit width selected: a full page (1100 px) in 960 px is 87 %
    expect(fit.getAttribute('aria-pressed')).toBe('true')
    expect(percent()).toBe('87%')
    // a wide window: never above 100 %
    resize(1400, 600)
    expect(percent()).toBe('100%')
    resize(960, 600)
    expect(percent()).toBe('87%')
    // a manual zoom deselects it, and a resize then keeps the zoom
    controls[2]!.click()
    flushSync()
    expect(percent()).toBe('97%')
    expect(paper()).toBe('0.97')
    expect(fit.getAttribute('aria-pressed')).toBe('false')
    resize(700, 600)
    expect(percent()).toBe('97%')
    // Ctrl+0 selects it again
    key('0', { code: 'Digit0', ctrlKey: true })
    expect(fit.getAttribute('aria-pressed')).toBe('true')
    expect(percent()).toBe('63%')
    // the button is a toggle: off keeps the zoom, on fits again
    fit.click()
    flushSync()
    expect(fit.getAttribute('aria-pressed')).toBe('false')
    resize(960, 600)
    expect(percent()).toBe('63%')
    fit.click()
    flushSync()
    expect(fit.getAttribute('aria-pressed')).toBe('true')
    expect(percent()).toBe('87%')
  })

  it('music Fit width settles after a resize: a scrollbar that comes and goes never swings the zoom', async () => {
    // the owner's bug (batch36 dry run): Canon in D's fit jumped 93 % and 95 % for ever, as
    // each fit moved the scrollbar and so the width the next fit measured
    const canon = readFileSync(
      resolve(
        dirname(fileURLToPath(import.meta.url)),
        '../../../packages/music-library/library/pieces/classical-pachelbel-canon.gladmusic',
      ),
      'utf8',
    )
    const { host, resize } = await open(parseMusicFile(canon))
    await vi.waitFor(() =>
      expect(host.querySelector('.music-status [data-zoom-percent]')).not.toBeNull(),
    )
    const zoom = () => Number(host.querySelector<HTMLElement>('.music-paper')!.style.zoom || 1)
    // a browser whose score area loses 15 px to a vertical scrollbar whenever the zoom is
    // the larger of the two it swings between
    for (const height of [420, 500, 580, 700]) {
      resize(960, height)
      const seen: number[] = []
      for (let i = 0; i < 8; i++) {
        seen.push(zoom())
        resize(zoom() >= Math.max(...seen) ? 945 : 960, height)
      }
      expect(new Set(seen.slice(2)).size, `${height}: ${seen.join(' ')}`).toBe(1)
      expect(zoom()).toBeLessThanOrEqual(1)
    }
    // and the score keeps its gutter, so a real scrollbar never changes the width it reads
    expect(musicCss).toMatch(/\.music-score \{[^}]*scrollbar-gutter: stable/)
  })

  it('music Ctrl+wheel anywhere in the editor zooms the score and never the page', async () => {
    const { host, actualSize } = await open()
    await actualSize()
    const percent = () => host.querySelector('[data-zoom-percent]')!.textContent!.trim()
    const wheel = (target: Element, init: WheelEventInit) => {
      const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init })
      target.dispatchEvent(event)
      flushSync()
      return event
    }
    // over the score, over the status bar and the toolbar (and the banners above the score)
    const places = [
      host.querySelector('.music-score')!,
      host.querySelector('.music-status')!,
      host.querySelector('.music-toolbar')!,
    ]
    let expected = 100
    for (const place of places) {
      const event = wheel(place, {
        deltaY: -100,
        deltaMode: 1,
        ctrlKey: true,
        clientX: 10,
        clientY: 10,
      })
      expected += 10
      expect(event.defaultPrevented, place.className).toBe(true)
      expect(percent()).toBe(`${expected}%`)
    }
    // a plain wheel still scrolls
    expect(wheel(places[0]!, { deltaY: 100 }).defaultPrevented).toBe(false)
  })

  it('on a coarse pointer the chord symbols stay below the taller bar-number strip', async () => {
    const chordTops = (host: HTMLElement) =>
      [...host.querySelectorAll<HTMLElement>('.music-chord')].map((c) => parseFloat(c.style.top))
    const chorded = () => {
      const doc = score()
      for (const bar of doc.sections[0]!.bars) bar.chords = [{ beat: 1, symbol: 'C' }]
      return doc
    }
    const fine = await open(chorded())
    await vi.waitFor(() => expect(fine.host.querySelector('.music-chord')).not.toBeNull())
    expect(Math.min(...chordTops(fine.host))).toBeLessThan(66)
    unmountAll()
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(pointer: coarse)',
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const touch = await open(chorded())
    await vi.waitFor(() => expect(touch.host.querySelector('.music-chord')).not.toBeNull())
    // the strip runs from 22 px to 66 px on touch (music.css)
    expect(Math.min(...chordTops(touch.host))).toBeGreaterThanOrEqual(66)
  })

  it('toolbar buttons keep an icon and a name when narrow screens hide their labels', async () => {
    const { host } = await open()
    const buttons = [...host.querySelectorAll<HTMLButtonElement>('.music-toolbar button')]
    expect(buttons.length).toBeGreaterThan(10)
    for (const button of buttons) {
      // at 760 px and below `.music-tool-label` is display: none (music.css)
      const narrow = button.cloneNode(true) as HTMLButtonElement
      for (const label of narrow.querySelectorAll('.music-tool-label')) label.remove()
      const visible = !!narrow.querySelector('svg') || !!narrow.textContent?.trim()
      expect(visible, button.title || button.textContent || button.outerHTML).toBe(true)
      expect(
        button.getAttribute('aria-label') || narrow.textContent?.trim() || button.title,
      ).toBeTruthy()
    }
    for (const label of [en.addEditChord, en.addBar, en.duplicate, en.delete]) {
      const button = host.querySelector<HTMLButtonElement>(
        `.music-toolbar button[aria-label="${label}"]`,
      )
      expect(button?.querySelector('svg'), label).not.toBeNull()
      expect(button!.title).toContain(
        {
          [en.addEditChord]: en.addEditChord,
          [en.addBar]: en.addBarAfter,
          [en.duplicate]: en.duplicateBar,
          [en.delete]: en.deleteBar,
        }[label],
      )
    }
  })

  it('Play/Pause, Stop and Loop are icon-only square buttons named by their state', async () => {
    const player = new Player()
    const { host, button } = await open(score(), player)
    const transport = host.querySelector<HTMLElement>('.music-transport')!
    const play = transport.querySelector<HTMLButtonElement>('.music-play')!
    const stop = button(en.stop)
    const loop = button(en.loop)
    for (const control of [play, stop, loop]) {
      // owner, 2026-11-20: no visible text at any width, the shared square icon button
      expect(control.textContent?.trim()).toBe('')
      expect(control.querySelector('svg')).not.toBeNull()
      expect(control.classList.contains('gladoffice-tool-button')).toBe(true)
      expect(control.closest('.music-transport')).toBe(transport)
    }
    expect(play.getAttribute('aria-label')).toBe(en.play)
    expect(play.title).toBe(`${en.play} (${en.spaceKey})`)
    expect(play.getAttribute('aria-pressed')).toBe('false')
    expect(stop.getAttribute('aria-label')).toBe(en.stop)
    expect(stop.title).toBe(en.stop)
    expect(loop.getAttribute('aria-label')).toBe(en.loop)
    expect(loop.title).toBe(en.loopTooltip)
    expect(loop.getAttribute('aria-pressed')).toBe('false')
    player.playing = true
    flushSync()
    expect(play.getAttribute('aria-label')).toBe(en.pause)
    expect(play.title).toBe(`${en.pause} (${en.spaceKey})`)
    expect(play.getAttribute('aria-pressed')).toBe('true')
    expect(play.textContent?.trim()).toBe('')
    player.playing = false
    flushSync()
    expect(play.getAttribute('aria-label')).toBe(en.play)
    loop.click()
    flushSync()
    expect(loop.getAttribute('aria-pressed')).toBe('true')
    expect(loop.getAttribute('aria-label')).toBe(en.loop)
    // the stacked-label code is gone (fix/music-play-width)
    const source = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), '../src/MusicToolbar.svelte'),
      'utf8',
    )
    expect(source).not.toContain('music-play-label')
  })

  it('the Play button shows a spinner while sound is preparing', async () => {
    const player = new Player()
    const { host } = await open(score(), player)
    const play = host.querySelector<HTMLButtonElement>('.music-play')!
    expect(play.querySelector('.music-spinner')).toBeNull()
    player.playing = true
    player.waiting = true
    flushSync()
    // the same square button: a spinner for its icon, still no visible text
    expect(host.querySelector('.music-play')).toBe(play)
    expect(play.querySelector('svg.music-spinner')).not.toBeNull()
    expect(play.querySelectorAll('svg')).toHaveLength(1)
    expect(play.textContent?.trim()).toBe('')
    expect(play.getAttribute('aria-label')).toBe(en.preparingSound)
    expect(play.title).toBe(en.preparingSound)
    expect(play.getAttribute('aria-busy')).toBe('true')
    expect(play.classList.contains('gladoffice-tool-button')).toBe(true)
    player.waiting = false
    flushSync()
    expect(play.querySelector('.music-spinner')).toBeNull()
    expect(play.getAttribute('aria-label')).toBe(en.pause)
    expect(play.getAttribute('aria-busy')).toBe('false')
  })

  it('keyboard users switch tracks and add or edit a chord at the selected beat', async () => {
    const { surface, key, dismiss, controller, host, button } = await open()
    expect(surface.tabIndex).toBe(0)
    surface.focus()
    key('ArrowRight')
    key('ArrowRight')
    key('ArrowDown', { altKey: true })
    expect(controller.track).toBe('low')
    expect(host.querySelector('.music-status')?.textContent).toContain(en.track_low)
    key('ArrowUp', { altKey: true })
    expect(controller.track).toBe('melody')
    key('ArrowRight')
    key('k')
    expect(host.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toContain('beat 2')
    const input = host.querySelector<HTMLInputElement>('.music-popover input')!
    input.value = 'Dm'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    host
      .querySelector('.music-popover form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    flushSync()
    expect(controller.doc.sections[0]!.bars[0]!.chords).toEqual([{ beat: 2, symbol: 'Dm' }])
    button('Add/Edit chord (K)').click()
    flushSync()
    expect(host.querySelector<HTMLInputElement>('.music-popover input')!.value).toBe('Dm')
    dismiss(host.querySelector<HTMLElement>('.music-popover')!)
    expect(document.activeElement).toBe(surface)
    button(en.addBarAfter).click()
    flushSync()
    await vi.waitFor(() => expect(host.querySelectorAll('.music-bar-number')).toHaveLength(4))
    // the new bar is selected
    expect(host.querySelectorAll('.music-bar-number')[1]!.getAttribute('aria-pressed')).toBe('true')
    key('k')
    expect(host.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toContain(
      'bar 2, beat 1',
    )
    const empty = host.querySelector<HTMLInputElement>('.music-popover input')!
    empty.value = 'F'
    empty.dispatchEvent(new Event('input', { bubbles: true }))
    host
      .querySelector('.music-popover form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    flushSync()
    expect(controller.doc.sections[0]!.bars[1]!.chords).toEqual([{ beat: 1, symbol: 'F' }])
    expect(controller.doc.sections[0]!.bars[1]!.notes.melody).toBeUndefined()
  })

  it('a chord being typed stays when the tab goes behind', async () => {
    // docs/spec/shell.md, Background tabs rest: Home and the tab strip lie outside the
    // editor, and leaving the tab never drops what was typed
    const { surface, key, host } = await open()
    const home = document.body.appendChild(document.createElement('button'))
    surface.focus()
    key('ArrowRight')
    key('k')
    const popover = host.querySelector<HTMLElement>('.music-popover')!
    // a browser light-dismisses an auto popover on any press outside it (jsdom does not)
    expect(popover.getAttribute('popover')).not.toBe('auto')
    const input = popover.querySelector<HTMLInputElement>('input')!
    input.value = 'Dm7'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    home.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    home.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    flushSync()
    expect(popover.isConnected).toBe(true)
    expect(input.value).toBe('Dm7')
    // Escape in it, or a press elsewhere in the editor, still closes it
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    flushSync()
    expect(host.querySelector('.music-popover')).toBeNull()
    key('k')
    expect(host.querySelector('.music-popover')).not.toBeNull()
    surface.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    flushSync()
    expect(host.querySelector('.music-popover')).toBeNull()
    home.remove()
  })

  it('native controls keep Space and Enter while score Space toggles playback', async () => {
    const { key, pick, button, play, controller } = await open()
    pick(0)
    const add = button(en.addBarAfter)
    add.focus()
    expect(key(' ', {}, add).defaultPrevented).toBe(false)
    expect(key('Enter', {}, add).defaultPrevented).toBe(false)
    expect(play).not.toHaveBeenCalled()
    // jsdom does not synthesize the browser's native click from a key press.
    add.click()
    flushSync()
    expect(controller.doc.sections[0]!.bars).toHaveLength(4)
    expect(key(' ').defaultPrevented).toBe(true)
    expect(play).toHaveBeenCalledOnce()
  })

  it('chord editors and context menus flip and clamp inside the viewport', async () => {
    vi.stubGlobal('innerWidth', 390)
    vi.stubGlobal('innerHeight', 600)
    let height = 220
    const original = HTMLElement.prototype.getBoundingClientRect
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.matches('.music-popover, .music-menu')
        ? {
            x: 0,
            y: 0,
            left: 0,
            top: 0,
            width: 280,
            height,
            bottom: height,
            right: 280,
            toJSON: () => ({}),
          }
        : original.call(this)
    })
    const doc = score()
    doc.sections[0]!.bars[0]!.chords = [{ beat: 1, symbol: 'C' }]
    const { host, dismiss } = await open(doc)
    const style = host.appendChild(document.createElement('style'))
    style.textContent = musicCss
    host.querySelector('.music-chord')!.dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        clientX: 300,
        clientY: 590,
      }),
    )
    flushSync()
    // the chord editor is clamped; the bar menu flips left of the pointer (packages/ui
    // menu-position, docs/spec/shell.md, Menus stay in the window)
    const check = (selector: string, left = 102) => {
      const overlay = host.querySelector<HTMLElement>(selector)!
      expect(Number.parseFloat(overlay.style.left)).toBe(left)
      expect(Number.parseFloat(overlay.style.top)).toBeGreaterThanOrEqual(8)
      expect(
        Number.parseFloat(overlay.style.top) + Math.min(height, innerHeight - 16),
      ).toBeLessThanOrEqual(innerHeight - 8)
      expect(getComputedStyle(overlay).overflowY).toBe('auto')
      if (left === 102) expect(getComputedStyle(overlay).maxHeight).toBe('calc(100dvh - 16px)')
      return overlay
    }
    const chord = check('.music-popover')
    expect(Number.parseFloat(chord.style.top)).toBeLessThan(590)
    height = 900
    window.dispatchEvent(new Event('resize'))
    flushSync()
    expect(check('.music-popover').style.top).toBe('8px')
    dismiss(chord)
    height = 220
    host.querySelector('.music-system-svg')!.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 300,
        clientY: 590,
      }),
    )
    flushSync()
    check('.music-menu', 20)
    height = 900
    window.dispatchEvent(new Event('resize'))
    flushSync()
    expect(check('.music-menu', 20).style.top).toBe('8px')
    vi.unstubAllGlobals()
  })

  it('issue tooltips format codes and locations using the current dictionary', async () => {
    const doc = score()
    doc.sections[0]!.bars[0]!.notes.melody = [{ pitch: 10, dur: { base: 4 } }]
    doc.tracks[0]!.instrument.params.index = 100
    const { host, update } = await open(doc)
    // The marker dictionary proves both surfaces format codes, values and labels.
    const strings = Object.fromEntries(
      Object.entries(en).map(([k, v]) => [k, `[next] ${v}`]),
    ) as MusicStrings
    update({ strings })
    flushSync()
    const all = host.querySelector<HTMLElement>('.music-issues')!.title
    const bar = host.querySelector<HTMLElement>('.music-issue')!.title
    expect(all).toContain('[next]')
    expect(bar).toContain('[next]')
    for (const text of [all, bar]) {
      expect(text).toContain('A')
      expect(text).toContain('1')
      expect(text).toContain('[next] Melody')
      expect(text).toContain('4')
      expect(text).toContain('16')
      expect(text).toContain('A#-1')
      expect(text).toContain('A0')
      expect(text).toContain('C8')
      expect(text).not.toMatch(/\{\w+\}/)
    }
    expect(all).toContain('[next] Brightness')
    expect(all).toContain('100')
    expect(all).toContain('0')
    expect(all).toContain('8')
  })

  it('chord symbols and bar numbers are one tab stop each and arrows move along them', async () => {
    const doc = score()
    doc.sections[0]!.bars.forEach(
      (bar) =>
        (bar.chords = [
          { beat: 1, symbol: 'C' },
          { beat: 3, symbol: 'G' },
        ]),
    )
    const { host } = await open(doc)
    for (const selector of ['.music-bar-number', '.music-chord']) {
      const items = () => [...host.querySelectorAll<HTMLButtonElement>(selector)]
      const stops = () => items().flatMap((b, i) => (b.tabIndex === 0 ? [i] : []))
      await vi.waitFor(() => expect(stops()).toEqual([0]))
      const press = (key: string) => {
        ;(document.activeElement as HTMLElement).dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
        )
        flushSync()
      }
      items()[0]!.focus()
      press('ArrowRight')
      expect(document.activeElement).toBe(items()[1])
      expect(stops()).toEqual([1])
      press('End')
      expect(document.activeElement).toBe(items().at(-1))
      press('Home')
      press('ArrowLeft')
      expect(document.activeElement).toBe(items()[0])
      expect(stops()).toEqual([0])
    }
  })

  it('the bar menu takes arrow keys, Home, End and Escape, and opens from the bar-number strip and a touch press', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const { host, surface } = await open()
      const number = () => host.querySelectorAll<HTMLElement>('.music-bar-number')[1]!
      const items = () => [
        ...host.querySelectorAll<HTMLButtonElement>('.music-menu [role="menuitem"]'),
      ]
      const press = (key: string) => {
        ;(document.activeElement as HTMLElement).dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
        )
        flushSync()
      }
      const opened = new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 5,
        clientY: 5,
      })
      number().dispatchEvent(opened)
      flushSync()
      expect(opened.defaultPrevented).toBe(true)
      expect(items()).toHaveLength(8)
      await vi.waitFor(() => expect(document.activeElement).toBe(items()[0]))
      press('ArrowDown')
      expect(document.activeElement).toBe(items()[1])
      press('ArrowUp')
      press('ArrowUp')
      expect(document.activeElement).toBe(items().at(-1))
      press('Home')
      expect(document.activeElement).toBe(items()[0])
      press('End')
      expect(document.activeElement).toBe(items().at(-1))
      press('Escape')
      expect(items()).toHaveLength(0)
      expect(document.activeElement).toBe(surface)
      // a 500 ms touch press on the strip
      const touch = (type: string) =>
        number().dispatchEvent(
          Object.assign(
            new MouseEvent(type, { bubbles: true, button: 0, clientX: 5, clientY: 5 }),
            {
              pointerType: 'touch',
              pointerId: 1,
            },
          ),
        )
      touch('pointerdown')
      flushSync()
      vi.advanceTimersByTime(499)
      flushSync()
      expect(items()).toHaveLength(0)
      vi.advanceTimersByTime(1)
      flushSync()
      expect(items()).toHaveLength(8)
    } finally {
      vi.useRealTimers()
    }
  })

  it('Shorter notes closes on Escape and on a press outside', async () => {
    const { host } = await open()
    const more = host.querySelector<HTMLButtonElement>(`button[aria-label="${en.moreValues}"]`)!
    const menu = () => host.querySelector('.music-more-menu')
    for (const close of ['Escape', 'outside']) {
      more.click()
      flushSync()
      expect(menu()).not.toBeNull()
      if (close === 'Escape')
        more.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      else document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
      flushSync()
      expect(menu(), close).toBeNull()
    }
  })

  it('the score has no tooltip and describes its keys to assistive technology', async () => {
    const { surface } = await open()
    expect(surface.hasAttribute('title')).toBe(false)
    const described = document.getElementById(surface.getAttribute('aria-describedby')!)
    // in the system's key names (Alt off the Mac, ⌥ on it)
    expect(described?.textContent).toBe(platformShortcuts(en.keyboardShortcuts))
    expect(described?.textContent).toContain('Alt+Up/Down')
  })

  it('an empty score says so instead of playing silence', async () => {
    const doc = score()
    for (const bar of doc.sections[0]!.bars) bar.notes = {}
    const { key, play, host } = await open(doc)
    key(' ')
    expect(play).not.toHaveBeenCalled()
    expect(host.querySelector('.music-message')?.textContent).toBe(
      'There are no notes to play yet.',
    )
    // with a note it plays
    const filled = await open()
    filled.key(' ')
    expect(filled.play).toHaveBeenCalledOnce()
  })

  it('a Play that fails says why, until the next Play', async () => {
    const { key, play, host } = await open()
    const said = () => host.querySelector('.music-message')?.textContent ?? ''
    const says = (words: string) =>
      vi.waitFor(() => {
        flushSync()
        expect(said()).toContain(words)
      })
    play.mockRejectedValueOnce(new Error('the clock broke'))
    key(' ')
    await says('Could not render the music: the clock broke')
    play.mockRejectedValueOnce(new SoundOutputError())
    key(' ')
    await says('Connect speakers or headphones')
    key(' ')
    flushSync()
    expect(said()).not.toContain('sound output')
  })

  it('the issue count is a button that describes every issue, with note names', async () => {
    const doc = score()
    doc.sections[0]!.bars[0]!.notes.melody = [
      { pitch: 124, dur: { base: 4 } },
      ...doc.sections[0]!.bars[0]!.notes.melody!.slice(1),
    ]
    const { host } = await open(doc)
    const count = host.querySelector<HTMLElement>('.music-issues')!
    expect(count.tagName).toBe('BUTTON')
    expect(count.tabIndex).toBe(0)
    const described = document.getElementById(count.getAttribute('aria-describedby')!)!
    expect(described.textContent).toContain('Pitch E9 is outside Electric piano’s range A0–C8.')
    expect(described.textContent).toBe(count.title)
  })

  it('the problems list opens from the count and a row selects its note or bar', async () => {
    const doc = score()
    // a note out of range in bar 2 of the second track, and a bar too long in bar 3
    doc.sections[0]!.bars[1]!.notes.low = [{ pitch: 124, dur: { base: 1 } }]
    doc.sections[0]!.bars[2]!.notes.melody!.push({ pitch: 60, dur: { base: 4 } })
    const { host, controller } = await open(doc)
    const count = host.querySelector<HTMLButtonElement>('.music-issues')!
    expect(count.getAttribute('aria-expanded')).toBe('false')
    count.click()
    flushSync()
    expect(count.getAttribute('aria-expanded')).toBe('true')
    const rows = () => [...host.querySelectorAll<HTMLButtonElement>('.music-issue-list button')]
    expect(rows()).toHaveLength(controller.issues.length)
    expect(rows().map((row) => row.textContent?.trim())).toEqual(
      expect.arrayContaining([expect.stringContaining('Pitch E9 is outside')]),
    )
    // the note's row selects that note on its track and closes the list
    rows()
      .find((row) => row.textContent?.includes('Pitch E9'))!
      .click()
    flushSync()
    expect(controller.track).toBe('low')
    expect(controller.selection?.focus).toMatchObject({ bar: 2, note: 1 })
    expect(host.querySelector('.music-issue-list')).toBeNull()
    // the bar's row selects the bar
    count.click()
    flushSync()
    rows()
      .find((row) => row.textContent?.includes('sixteenths'))!
      .click()
    flushSync()
    expect(controller.selection).toBeNull()
    expect(host.querySelector('.music-bar-number.selected')?.textContent?.trim()).toBe('3')
  })

  it('the shortcuts button is the last control before Zoom out and opens the list', async () => {
    const { host } = await open()
    expect(host.querySelector('.music-toolbar [data-shortcuts-button]')).toBeNull()
    const zoomOut = await vi.waitFor(() => {
      const found = host.querySelector<HTMLElement>(
        `.music-status button[aria-label="${en.zoomOut}"]`,
      )
      expect(found).not.toBeNull()
      return found!
    })
    const controls = [
      ...host.querySelectorAll<HTMLElement>('.music-status button, .music-status [role="slider"]'),
    ]
    const help = controls[controls.indexOf(zoomOut) - 1]!
    expect(help.hasAttribute('data-shortcuts-button')).toBe(true)
    expect(help.getAttribute('aria-label')).toBe(en.shortcutsHelp)
    expect(help.title).toBe(`${en.shortcutsHelp} (?)`)
    help.click()
    flushSync()
    const list = await vi.waitFor(
      () => {
        const found = document.querySelector<HTMLElement>('[data-shortcuts-dialog]')
        expect(found).not.toBeNull()
        return found!
      },
      { timeout: 15_000 },
    )
    expect(list.querySelector('h2')?.textContent).toBe(en.shortcutsHelp)
    const rows = [...list.querySelectorAll('.shortcuts-row')].map((row) => [
      row.querySelector('dt')?.textContent,
      row.querySelector('kbd')?.textContent,
    ])
    expect(rows[0]).toEqual(['write a note', 'A–G'])
    // the list ends with Search commands, as in every editor (docs/spec/command-search.md),
    // and the shell's F6 and Shift+F6 (docs/spec/accessibility.md, No trap)
    expect(rows.at(-4)).toEqual(['play or pause', 'Space'])
    expect(rows.at(-3)?.[0]).toBe('Search commands')
    expect(rows.at(-2)).toEqual(['Move between the top bar and the editor', 'F6'])
    expect(rows.at(-1)).toEqual(['Status bar', 'Shift+F6'])
    expect(rows).toHaveLength(en.keyboardShortcuts.split(';').length + 3)
    list.querySelector<HTMLButtonElement>('[data-close]')!.click()
    flushSync()
    expect(document.querySelector('[data-shortcuts-dialog]')).toBeNull()
  })

  it('the score is drawn once its area has a size, and the zoom group has its room from the start', async () => {
    const { host, resize } = await open(score(), undefined, false)
    // nothing laid out at a guessed width that the fit zoom would then move (music.md, Zoom)
    expect(host.querySelector('.music-paper')).toBeNull()
    // the status bar keeps the zoom group's room while the group loads
    expect(
      host.querySelector('.music-status-end > :is(.music-zoom-room, [data-zoom-group])'),
    ).not.toBeNull()
    resize(960)
    await vi.waitFor(() => expect(host.querySelector('.music-bar-number')).not.toBeNull(), {
      timeout: 15_000,
    })
    expect(host.querySelector('.music-title')).not.toBeNull()
    await vi.waitFor(() => expect(host.querySelector('[data-zoom-group]')).not.toBeNull())
    expect(host.querySelector('.music-zoom-room')).toBeNull()
    // a hidden tab's area has no size: the page stays, its notes not drawn again
    const paper = host.querySelector('.music-paper')
    resize(0)
    flushSync()
    expect(host.querySelector('.music-paper')).toBe(paper)
  })

  it('a double click on the title renames the song in place', async () => {
    const { host, controller } = await open()
    const before = controller.doc.meta.title
    const title = () => host.querySelector<HTMLElement>('.music-title')!
    title().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    flushSync()
    const field = host.querySelector<HTMLInputElement>('input.music-title-field')!
    expect(field.value).toBe(before)
    // Escape keeps the old title; an input method's own Escape is not that
    field.value = 'Gone'
    field.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true }),
    )
    flushSync()
    expect(host.querySelector('input.music-title-field')).toBe(field)
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    flushSync()
    expect(controller.doc.meta.title).toBe(before)
    expect(host.querySelector('input.music-title-field')).toBeNull()
    // a blank title keeps it too
    title().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    flushSync()
    let next = host.querySelector<HTMLInputElement>('input.music-title-field')!
    next.value = '   '
    next.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    flushSync()
    expect(controller.doc.meta.title).toBe(before)
    // Enter sets it, as one undo step
    title().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    flushSync()
    next = host.querySelector<HTMLInputElement>('input.music-title-field')!
    next.value = 'Evening Song'
    next.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    flushSync()
    expect(controller.doc.meta.title).toBe('Evening Song')
    expect(title().textContent).toBe('Evening Song')
    controller.undo()
    expect(controller.doc.meta.title).toBe(before)
  })

  it('paste as new bars inserts the clip after the selected bar instead of overwriting', async () => {
    const { controller, host, surface, pick, key } = await open()
    const section = controller.doc.sections[0]!.id
    const bars = () => controller.doc.sections[0]!.bars
    const store = new Map<string, string>()
    const data = {
      setData: (type: string, value: string) => void store.set(type, value),
      getData: (type: string) => store.get(type) ?? '',
    }
    const fire = (type: 'copy' | 'paste') => {
      const event = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'clipboardData', { value: data })
      surface.dispatchEvent(event)
      flushSync()
    }
    // bars 1-2 copied, pasted as new bars after bar 3 (the last): the song grows to 5
    pick(0)
    host
      .querySelectorAll<HTMLButtonElement>('.music-bar-number')[1]!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    flushSync()
    fire('copy')
    pick(2)
    key('V', { ctrlKey: true, shiftKey: true })
    fire('paste')
    expect(bars()).toHaveLength(5)
    expect(bars()[2]!.notes.melody![0]!.pitch).toBe(67)
    expect(bars()[3]!.notes.melody![0]!.pitch).toBe(60)
    expect(bars()[4]!.notes.melody![0]!.pitch).toBe(64)
    // the new bars are selected, and it was one undo step
    await vi.waitFor(() =>
      expect(
        [...host.querySelectorAll('.music-bar-number.selected')].map((b) => b.textContent?.trim()),
      ).toEqual(['4', '5']),
    )
    controller.undo()
    expect(bars()).toHaveLength(3)
    // a notes clip of six quarters after bar 1: two new bars, the second half rests
    controller.select({ section, bar: 1, note: 1 })
    controller.select({ section, bar: 2, note: 2 }, true)
    flushSync()
    fire('copy')
    controller.select({ section, bar: 1, note: 1 })
    flushSync()
    key('V', { ctrlKey: true, shiftKey: true })
    fire('paste')
    expect(bars()).toHaveLength(5)
    expect(bars()[0]!.notes.melody![0]!.pitch).toBe(60)
    expect(bars()[1]!.notes.melody!.map((e) => e.pitch)).toEqual([60, 61, 62, 63])
    expect(
      bars()[2]!
        .notes.melody!.slice(0, 2)
        .map((e) => e.pitch),
    ).toEqual([64, 65])
    expect(
      bars()[2]!
        .notes.melody!.slice(2)
        .every((e) => e.pitch === null),
    ).toBe(true)
    expect(bars()[3]!.notes.melody![0]!.pitch).toBe(64)
    // a plain paste still writes over what is there
    controller.undo()
    controller.select({ section, bar: 3, note: 1 })
    flushSync()
    fire('paste')
    expect(bars()).toHaveLength(3)
    // the bar menu's item uses the last copy (no readable system clipboard here)
    host
      .querySelectorAll<HTMLElement>('.music-bar-number')[0]!
      .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    flushSync()
    const item = [
      ...host.querySelectorAll<HTMLButtonElement>('.music-menu [role="menuitem"]'),
    ].find((button) => button.textContent === en.pasteAsNewBars)!
    item.click()
    await vi.waitFor(() => expect(bars()).toHaveLength(5))
    expect(bars()[1]!.notes.melody!.map((e) => e.pitch)).toEqual([60, 61, 62, 63])
  })

  it('existing warnings, chord errors and accompaniment hints follow live language changes', async () => {
    const { host, key, dismiss, update, controller, pick } = await open()
    const strings = {
      ...en,
      noDotted64th: '[next] duration hint',
      unknownChord: '[next] unknown {symbol}',
      accompanimentHint: '[next] auto {track}',
      track_pad: '[next] pad',
      lastBar: '[next] last bar',
    }
    controller.select({ section: controller.doc.sections[0]!.id, bar: 1, note: 1 })
    flushSync()
    key('1')
    key('.')
    expect(host.querySelector('.music-message')?.textContent).toBe(en.noDotted64th)
    update({ strings })
    flushSync()
    expect(host.querySelector('.music-message')?.textContent).toBe('[next] duration hint')
    update({ strings: en })
    pick(0)
    key('k')
    const input = host.querySelector<HTMLInputElement>('.music-popover input')!
    input.value = 'Zz'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    host
      .querySelector('.music-popover form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    flushSync()
    expect(host.querySelector('.music-error')?.textContent).toContain('Zz')
    update({ strings })
    flushSync()
    expect(host.querySelector('.music-error')?.textContent).toBe('[next] unknown Zz')
    dismiss(host.querySelector<HTMLElement>('.music-popover')!)
    // Refused document edits store the same structured message as keyboard hints.
    controller.apply([
      { op: 'deleteBar', section: 'a', bar: 3 },
      { op: 'deleteBar', section: 'a', bar: 2 },
    ])
    update({ strings: en })
    // bar 1 is still selected: a second click on it would clear the selection
    key('Escape')
    pick(0)
    host.querySelector<HTMLButtonElement>(`button[title="${en.deleteBar}"]`)!.click()
    flushSync()
    update({ strings })
    flushSync()
    expect(host.querySelector('.music-message')?.textContent).toBe('[next] last bar')

    const auto = await open(newScore())
    const pad = [...auto.host.querySelectorAll<HTMLElement>('.music-staff-name')].find(
      (label) => label.textContent === en.track_pad,
    )!
    auto.host.querySelector('.music-system-svg')!.dispatchEvent(
      new MouseEvent('pointerdown', {
        bubbles: true,
        button: 0,
        clientX: 150,
        clientY: Number.parseFloat(pad.style.top) + 48,
      }),
    )
    flushSync()
    expect(auto.host.querySelector('.music-hint')?.textContent).toContain(
      'Pad: generated from the chords and pattern',
    )
    auto.update({ strings })
    flushSync()
    expect(auto.host.querySelector('.music-hint')?.textContent).toContain('[next] auto [next] pad')
    // Convert to notes freezes the pad into an editable notes track, one undo step
    const convert = [...auto.host.querySelectorAll<HTMLButtonElement>('.music-hint button')].find(
      (b) => b.textContent?.trim() === en.convertToNotes,
    )!
    convert.click()
    flushSync()
    expect(auto.controller.doc.tracks.find((t) => t.id === 'pad')?.kind).toBe('notes')
    auto.controller.undo()
    expect(auto.controller.doc.tracks.find((t) => t.id === 'pad')?.kind).toBe('auto')
  })

  it('the panel is a bottom sheet that starts collapsed and opens from a tab or its handle', async () => {
    const { host } = await open()
    const panel = host.querySelector('.music-panel')!
    const handle = panel.querySelector<HTMLButtonElement>('.music-sheet-toggle')!
    expect(panel.classList.contains('sheet-open')).toBe(false)
    expect(handle.getAttribute('aria-expanded')).toBe('false')
    handle.click()
    flushSync()
    expect(panel.classList.contains('sheet-open')).toBe(true)
    handle.click()
    flushSync()
    expect(handle.getAttribute('aria-expanded')).toBe('false')
    panel.querySelectorAll<HTMLButtonElement>('.music-tab')[1]!.click()
    flushSync()
    expect(panel.classList.contains('sheet-open')).toBe(true)
  })

  it("music the first staff's name stands clear of the chord symbols in every system", async () => {
    const { host } = await open(newScore())
    const systems = [...host.querySelectorAll('.music-system')]
    expect(systems.length).toBeGreaterThan(1)
    await vi.waitFor(() =>
      expect(systems.every((system) => system.querySelector('.music-staff-name'))).toBe(true),
    )
    for (const system of systems) {
      const top = (selector: string) =>
        Number.parseFloat(system.querySelector<HTMLElement>(selector)!.style.top)
      // the name's 14 px line ends over the chord's; both under the bar numbers (music.css)
      expect(top('.music-staff-name') + 14).toBeLessThanOrEqual(top('.music-chord'))
      expect(top('.music-staff-name')).toBeGreaterThanOrEqual(46)
    }
  })

  it('the tab list holds only tabs and the panel headings follow the title', async () => {
    const { host } = await open()
    // the sheet handle sits beside the tab list, not in it (Lighthouse: aria-required-children)
    const list = host.querySelector('.music-panel [role="tablist"]')!
    expect([...list.children].every((c) => c.getAttribute('role') === 'tab')).toBe(true)
    // the score's title is the h1: the panel's sections are h2, never a skipped level
    expect(host.querySelector('.music-panel h3')).toBeNull()
    expect(host.querySelector('.music-panel h2')).not.toBeNull()
  })

  it('copies, cuts and pastes the selection through both clipboard types', async () => {
    const { controller, host, surface } = await open()
    const section = controller.doc.sections[0]!.id
    const pitches = (bar: number) =>
      controller.doc.sections[0]!.bars[bar - 1]!.notes.melody!.map((e) => e.pitch)
    const store = new Map<string, string>()
    const data = {
      setData: (type: string, value: string) => void store.set(type, value),
      getData: (type: string) => store.get(type) ?? '',
    }
    const fire = (type: 'copy' | 'cut' | 'paste') => {
      const event = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'clipboardData', { value: data })
      surface.dispatchEvent(event)
      flushSync()
      return event
    }
    controller.select({ section, bar: 1, note: 1 })
    controller.select({ section, bar: 1, note: 2 }, true)
    flushSync()
    expect(fire('copy').defaultPrevented).toBe(true)
    expect(JSON.parse(store.get(CLIP_MIME)!)).toMatchObject({ kind: 'notes' })
    expect(store.get(MUSICXML_CLIP_MIME)).toContain('<score-partwise')
    controller.select({ section, bar: 2, note: 3 })
    flushSync()
    fire('paste')
    expect(pitches(2)).toEqual([64, 65, 60, 61])
    fire('cut')
    expect(pitches(2)).toEqual([64, 65, null, 61])
    controller.undo()
    expect(pitches(2)).toEqual([64, 65, 60, 61])
    void host
  })

  it('cut puts the cut notes on both clipboard types and leaves rests; a paste brings them back; one undo each', async () => {
    const { controller, surface } = await open()
    const section = controller.doc.sections[0]!.id
    const pitches = (bar: number) =>
      controller.doc.sections[0]!.bars[bar - 1]!.notes.melody!.map((e) => e.pitch)
    const store = new Map<string, string>()
    const data = {
      setData: (type: string, value: string) => void store.set(type, value),
      getData: (type: string) => store.get(type) ?? '',
    }
    // Ctrl/Command+X: the browser fires cut on the focused score
    const fire = (type: 'cut' | 'paste') => {
      const event = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'clipboardData', { value: data })
      surface.dispatchEvent(event)
      flushSync()
      return event
    }
    controller.select({ section, bar: 1, note: 2 })
    controller.select({ section, bar: 1, note: 3 }, true)
    flushSync()
    expect(fire('cut').defaultPrevented).toBe(true)
    // the notes are gone: rests in their place, the bar still full
    expect(pitches(1)).toEqual([60, null, null, 63])
    // the clip holds the two cut notes, as GladOffice JSON and as MusicXML
    const clip = parseClip(store.get(CLIP_MIME)!)!
    expect(clip.kind).toBe('notes')
    expect(clip.kind === 'notes' && clip.events.map((e) => [e.pitch, e.dur.base])).toEqual([
      [61, 4],
      [62, 4],
    ])
    const xml = clipFromMusicXml(store.get(MUSICXML_CLIP_MIME)!)
    expect(
      xml.bars
        .flatMap((b) => b.notes.flat())
        .filter((e) => e.pitch !== null)
        .map((e) => e.pitch),
    ).toEqual([61, 62])
    // a paste at bar 3 writes the cut notes there
    controller.select({ section, bar: 3, note: 1 })
    flushSync()
    fire('paste')
    expect(pitches(3)).toEqual([61, 62, 69, 70])
    controller.undo()
    expect(pitches(3)).toEqual([67, 68, 69, 70])
    controller.undo()
    expect(pitches(1)).toEqual([60, 61, 62, 63])
  })

  it('a paste cut at the end of the section says what was left out', async () => {
    const { controller, host, surface, pick } = await open()
    const section = controller.doc.sections[0]!.id
    const store = new Map<string, string>()
    const data = {
      setData: (type: string, value: string) => void store.set(type, value),
      getData: (type: string) => store.get(type) ?? '',
    }
    const fire = (type: 'copy' | 'paste') => {
      const event = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'clipboardData', { value: data })
      surface.dispatchEvent(event)
      flushSync()
    }
    const message = () => host.querySelector('.music-message')?.textContent ?? null
    // a bars clip of bars 1-2 pasted at bar 3 of 3: one bar fits
    pick(0)
    host
      .querySelectorAll<HTMLButtonElement>('.music-bar-number')[1]!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    flushSync()
    fire('copy')
    pick(2)
    fire('paste')
    expect(controller.doc.sections[0]!.bars).toHaveLength(3)
    expect(controller.doc.sections[0]!.bars[2]!.notes.melody![0]!.pitch).toBe(60)
    expect(message()).toBe(en.pasteCut)
    // a notes clip that runs past the last bar
    controller.select({ section, bar: 1, note: 1 })
    controller.select({ section, bar: 1, note: 4 }, true)
    flushSync()
    fire('copy')
    controller.select({ section, bar: 3, note: 3 })
    flushSync()
    fire('paste')
    expect(message()).toBe(en.pasteCut)
    // one that fits says nothing
    controller.select({ section, bar: 2, note: 1 })
    flushSync()
    fire('paste')
    expect(message()).toBeNull()
  })

  it('keyboard-only entry writes a melody end to end and every action is one undo step', async () => {
    const doc = newScore()
    doc.tracks = doc.tracks.filter((track) => track.kind === 'notes')
    doc.sections[0]!.bars = [{ notes: {} }, { notes: {} }]
    const { controller, key, surface } = await open(doc)
    surface.focus()
    const melody = (bar: number) =>
      (controller.doc.sections[0]!.bars[bar - 1]!.notes.melody ?? []).map(
        (e) => `${e.pitch ?? 'r'}/${e.dur.base}${e.tie ? '~' : ''}`,
      )
    key('ArrowRight')
    key('5')
    expect(melody(1)).toEqual(['r/4', 'r/4', 'r/4', 'r/4'])
    for (const letter of ['c', 'd', 'e', 'f']) key(letter)
    expect(melody(1)).toEqual(['72/4', '74/4', '76/4', '77/4'])
    // auto-advance went on into bar 2
    expect(controller.selection?.focus).toEqual({ section: 'a', bar: 2, note: 1 })
    key('g')
    key('ArrowLeft')
    key('t')
    expect(melody(2)).toEqual(['79/4~', '79/4', 'r/4', 'r/4'])
    key('ArrowLeft')
    key('Delete')
    expect(melody(2)[0]).toBe('r/4')
    // one history step per action
    for (let i = 0; i < 3; i++) key('z', { ctrlKey: true })
    expect(melody(2)).toEqual([])
    expect(melody(1)).toEqual(['72/4', '74/4', '76/4', '77/4'])
  })

  it('arrows move the selected note and the selection, palette buttons act on the selection', async () => {
    const { controller, key, host } = await open()
    const section = controller.doc.sections[0]!.id
    const pitches = () => controller.doc.sections[0]!.bars[0]!.notes.melody!.map((e) => e.pitch)
    controller.select({ section, bar: 1, note: 2 })
    flushSync()
    key('ArrowUp')
    // C#4 keeps its sharp a step up: D#4
    expect(pitches()).toEqual([60, 63, 62, 63])
    key('ArrowDown', { ctrlKey: true })
    expect(pitches()).toEqual([60, 51, 62, 63])
    key('ArrowRight')
    expect(controller.selection?.focus).toEqual({ section, bar: 1, note: 3 })
    key('ArrowRight', { shiftKey: true })
    expect(controller.selected()).toHaveLength(2)
    // a value button changes the selected notes, bars staying full
    const eighth = host.querySelector<HTMLButtonElement>(`[aria-label="${en.durEighth}"]`)!
    eighth.click()
    flushSync()
    const bar = controller.doc.sections[0]!.bars[0]!.notes.melody!
    expect(bar.map((e) => [e.pitch, e.dur.base])).toEqual([
      [60, 4],
      [51, 4],
      [62, 8],
      [63, 8],
      [null, 4],
    ])
    // sharpen acts on the selection too
    host.querySelector<HTMLButtonElement>(`[aria-label="${en.sharpen}"]`)!.click()
    flushSync()
    expect(pitches()).toEqual([60, 51, 63, 64, null])
    // with nothing selected a value only sets the next entry's value
    key('Escape')
    host.querySelector<HTMLButtonElement>(`[aria-label="${en.durHalf}"]`)!.click()
    flushSync()
    expect(pitches()).toEqual([60, 51, 63, 64, null])
    expect(host.querySelector(`[aria-label="${en.durHalf}"]`)!.getAttribute('aria-pressed')).toBe(
      'true',
    )
  })

  it('the palette has labelled buttons and remembers play on entry', async () => {
    localStorage.removeItem('gladoffice.music.playOnEntry')
    const { host } = await open()
    const palette = host.querySelector('.music-palette')!
    expect(palette.getAttribute('role')).toBe('toolbar')
    for (const button of palette.querySelectorAll<HTMLButtonElement>('button')) {
      expect(button.getAttribute('aria-label'), button.outerHTML).toBeTruthy()
      expect(button.title, button.outerHTML).toBeTruthy()
    }
    const sound = palette.querySelector<HTMLButtonElement>(`[aria-label="${en.playOnEntry}"]`)!
    expect(sound.getAttribute('aria-pressed')).toBe('true')
    sound.click()
    flushSync()
    expect(sound.getAttribute('aria-pressed')).toBe('false')
    expect(localStorage.getItem('gladoffice.music.playOnEntry')).toBe('off')
    const again = await open()
    expect(
      again.host
        .querySelector(`.music-palette [aria-label="${en.playOnEntry}"]`)!
        .getAttribute('aria-pressed'),
    ).toBe('false')
    localStorage.removeItem('gladoffice.music.playOnEntry')
  })
})

describe('music single chord notes and the loop range', () => {
  /** bar 1 note 1 of the melody: C4 E4 G4 */
  function chordScore(): MusicDoc {
    const doc = score()
    const event = doc.sections[0]!.bars[0]!.notes.melody![0]!
    event.chord = [64, 67]
    return doc
  }
  const pitchesOf = (controller: MusicController) => {
    const e = controller.doc.sections[0]!.bars[0]!.notes.melody![0]!
    return e.pitch === null ? null : [e.pitch, ...(e.chord ?? [])].sort((a, b) => a - b)
  }

  it('a single chord note is deleted, moved and copied alone, the whole chord as before', async () => {
    const { controller, host, key, surface } = await open(chordScore())
    const at = { section: controller.doc.sections[0]!.id, bar: 1, note: 1 }
    controller.select(at, false, 64)
    flushSync()
    expect(host.querySelector('.music-status')!.textContent).toContain('E4')
    // up a step: E4 to F4, the selection follows the pitch
    key('ArrowUp')
    expect(pitchesOf(controller)).toEqual([60, 65, 67])
    expect(controller.selection?.pitch).toBe(65)
    // up again lands on G4: it steps over to A4
    key('ArrowUp')
    expect(pitchesOf(controller)).toEqual([60, 67, 69])
    expect(controller.selection?.pitch).toBe(69)
    // Alt+Shift walks the chord
    key('ArrowDown', { altKey: true, shiftKey: true })
    expect(controller.selection?.pitch).toBe(67)
    expect(controller.track).toBe('melody')
    // copy: that pitch as a one-note clip; cut: only that pitch goes
    const store = new Map<string, string>()
    const data = {
      setData: (type: string, value: string) => void store.set(type, value),
      getData: (type: string) => store.get(type) ?? '',
    }
    const fire = (type: 'copy' | 'cut') => {
      const event = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(event, 'clipboardData', { value: data })
      surface.dispatchEvent(event)
      flushSync()
    }
    fire('copy')
    expect(JSON.parse(store.get(CLIP_MIME)!).events).toEqual([{ pitch: 67, dur: { base: 4 } }])
    fire('cut')
    expect(pitchesOf(controller)).toEqual([60, 69])
    controller.undo()
    flushSync()
    // Delete: only the selected pitch, one undo step
    controller.select(at, false, 69)
    flushSync()
    key('Delete')
    expect(pitchesOf(controller)).toEqual([60, 67])
    expect(controller.selection?.pitch).toBeUndefined()
    key('z', { ctrlKey: true })
    expect(pitchesOf(controller)).toEqual([60, 67, 69])
    // the whole chord: arrows transpose it, Delete makes a rest
    controller.select(at)
    flushSync()
    key('ArrowUp', { shiftKey: true })
    expect(pitchesOf(controller)).toEqual([61, 68, 70])
    key('ArrowUp', { altKey: true, shiftKey: true })
    expect(controller.selection?.pitch).toBe(70)
    controller.select(at)
    flushSync()
    key('Delete')
    expect(pitchesOf(controller)).toBeNull()
  })

  it('a note click clears the bar selection and a second click on a selected bar clears it', async () => {
    const { controller, host, pick } = await open()
    const section = controller.doc.sections[0]!.id
    const selectedBars = () => host.querySelectorAll('.music-bar-number.selected').length
    pick(0)
    expect(selectedBars()).toBe(1)
    controller.select({ section, bar: 2, note: 1 })
    flushSync()
    expect(selectedBars()).toBe(0)
    expect(host.querySelectorAll('.music-bar-selected')).toHaveLength(0)
    // bars clear the note selection; a second click on the selected bar clears it
    pick(1)
    expect(controller.selection).toBeNull()
    expect(selectedBars()).toBe(1)
    pick(1)
    expect(selectedBars()).toBe(0)
    // a press on an empty part of the page clears notes and bars
    pick(2)
    controller.select({ section, bar: 1, note: 1 })
    pick(2)
    host
      .querySelector('.music-paper')!
      .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
    flushSync()
    expect(selectedBars()).toBe(0)
    expect(controller.selection).toBeNull()
  })

  it('the loop keeps its bars when the selection is cleared and follows a new bar selection', async () => {
    const { controller, host, pick, key, button } = await open()
    const looped = () =>
      [...host.querySelectorAll('.music-bar-number.looped')].map((b) => b.textContent)
    pick(1)
    button(en.loopTooltip).click()
    flushSync()
    expect(looped()).toEqual(['2'])
    expect(host.querySelectorAll('.music-loop-band')).toHaveLength(1)
    // the band has its own look, with a tooltip; the selection keeps its highlight
    expect(host.querySelector('.music-loop-band')!.getAttribute('title')).toBe(
      en.loopBand.replace('{from}', '2').replace('{to}', '2'),
    )
    key('Escape')
    expect(host.querySelectorAll('.music-bar-number.selected')).toHaveLength(0)
    expect(looped()).toEqual(['2'])
    // selecting a note or editing leaves the loop where it is
    controller.select({ section: controller.doc.sections[0]!.id, bar: 3, note: 1 })
    flushSync()
    key('ArrowUp')
    expect(looped()).toEqual(['2'])
    // a new bar selection moves it
    pick(2)
    expect(looped()).toEqual(['3'])
    button(en.loopTooltip).click()
    flushSync()
    expect(host.querySelectorAll('.music-loop-band')).toHaveLength(0)
    // with nothing selected, Loop takes the whole song
    key('Escape')
    button(en.loopTooltip).click()
    flushSync()
    expect(looped()).toEqual(['1', '2', '3'])
  })
})

describe('music lyrics entry', () => {
  const lyrics = (controller: MusicController, bar: number) =>
    (controller.doc.sections[0]!.bars[bar - 1]!.notes.melody ?? []).map((e) =>
      (e.lyric ?? [])
        .map((l) => `${l.verse ?? 1}:${l.text}${l.syllabic ? `(${l.syllabic})` : ''}`)
        .join(' '),
    )
  async function field(host: HTMLElement) {
    await vi.waitFor(() => expect(host.querySelector('.music-lyric-field')).not.toBeNull())
    return host.querySelector<HTMLInputElement>('.music-lyric-field')!
  }
  const label = (verse: number, bar: number, note: number) =>
    en.lyricField
      .replace('{verse}', String(verse))
      .replace('{bar}', String(bar))
      .replace('{note}', String(note))

  it('L opens the lyrics field at the selected note and every syllable is one undo step', async () => {
    const { host, controller, key, surface } = await open()
    surface.focus()
    key('ArrowRight')
    key('l')
    let input = await field(host)
    expect(document.activeElement).toBe(input)
    expect(input.getAttribute('inputmode')).toBe('text')
    expect(input.getAttribute('enterkeyhint')).toBe('next')
    // Hebrew, Arabic and Persian are typed right to left (Right-to-left syllables)
    expect(input.getAttribute('dir')).toBe('auto')
    input.value = 'Hel'
    key('-', {}, input)
    input = await field(host)
    expect(input.value).toBe('')
    input.value = 'lo'
    key(' ', {}, input)
    input = await field(host)
    input.value = 'world'
    key('Enter', {}, input)
    expect(host.querySelector('.music-lyric-field')).toBeNull()
    expect(lyrics(controller, 1)).toEqual(['1:Hel(begin)', '1:lo(end)', '1:world', ''])
    // the selection stays on the last note written, and each syllable undoes alone
    expect(controller.selection?.focus).toEqual({ section: 'a', bar: 1, note: 3 })
    key('z', { ctrlKey: true })
    expect(lyrics(controller, 1)).toEqual(['1:Hel(begin)', '1:lo(end)', '', ''])
    key('z', { ctrlKey: true })
    key('z', { ctrlKey: true })
    expect(lyrics(controller, 1)).toEqual(['', '', '', ''])
    // the Marks tab's Lyrics button opens it too, with the current syllable selected
    key('y', { ctrlKey: true })
    controller.select({ section: 'a', bar: 1, note: 1 })
    flushSync()
    const tab = [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
      (b) => b.textContent?.trim() === en.marks,
    )!
    tab.click()
    flushSync()
    const button = [...host.querySelectorAll<HTMLButtonElement>('.music-marks button')].find(
      (b) => b.textContent?.trim() === en.lyrics,
    )!
    button.click()
    flushSync()
    input = await field(host)
    expect(input.value).toBe('Hel')
    expect(document.activeElement).toBe(input)
  })

  it('a word past the last note joins the last syllable instead of replacing it', async () => {
    const { host, controller, key, surface } = await open()
    surface.focus()
    const last = sungNotes(controller.doc, controller.track).at(-1)!
    controller.select(last)
    flushSync()
    key('l')
    let input = await field(host)
    input.value = 'end'
    key(' ', {}, input)
    input = await field(host)
    // the field stays there with nothing selected, so typing goes on after the word
    expect(input.value).toBe('end')
    expect([input.selectionStart, input.selectionEnd]).toEqual([3, 3])
    expect(lyrics(controller, last.bar)[last.note - 1]).toBe('1:end')
  })

  it('pasted words that find no note are named in the status line', async () => {
    const { host, controller, key, surface } = await open()
    surface.focus()
    controller.select(sungNotes(controller.doc, controller.track).at(-1)!)
    flushSync()
    key('l')
    const paste = async (words: string) => {
      const input = await field(host)
      input.value = words
      input.dispatchEvent(new InputEvent('input', { bubbles: true }))
      flushSync()
      return host.querySelector('.music-status')!.textContent
    }
    expect(await paste('one two three')).toContain(en.lyricsCut)
    expect(await paste('last _')).not.toContain(en.lyricsCut)
  })

  it('the lyrics field is named by its verse, bar and note and Escape returns focus to the score', async () => {
    const { host, controller, key, surface } = await open()
    surface.focus()
    // a track without notes says so
    controller.track = 'low'
    controller.select(null)
    flushSync()
    controller.doc.sections[0]!.bars.forEach((bar) => {
      bar.notes.low = [{ pitch: null, dur: { base: 1 } }]
    })
    key('l')
    expect(host.querySelector('.music-lyric-field')).toBeNull()
    expect(host.querySelector('.music-status')!.textContent).toContain(en.lyricsNoNotes)
    controller.track = 'melody'
    flushSync()
    key('l')
    let input = await field(host)
    expect(input.getAttribute('aria-label')).toBe(label(1, 1, 1))
    expect(host.querySelector('.music-status')!.textContent).toContain(label(1, 1, 1))
    input.value = 'a'
    key(' ', {}, input)
    input = await field(host)
    expect(input.getAttribute('aria-label')).toBe(label(1, 1, 2))
    expect(controller.selection?.focus).toEqual({ section: 'a', bar: 1, note: 2 })
    key('ArrowDown', {}, input)
    input = await field(host)
    expect(input.getAttribute('aria-label')).toBe(label(2, 1, 2))
    key('Tab', {}, input)
    input = await field(host)
    expect(input.getAttribute('aria-label')).toBe(label(2, 2, 1))
    key('Escape', {}, input)
    expect(host.querySelector('.music-lyric-field')).toBeNull()
    expect(document.activeElement).toBe(surface)
    expect(controller.selection?.focus).toEqual({ section: 'a', bar: 2, note: 1 })
    // the next L opens in the verse last edited
    key('l')
    input = await field(host)
    expect(input.getAttribute('aria-label')).toBe(label(2, 2, 1))
  })

  it('typed letters survive a re-break of systems while the lyrics field is open', async () => {
    const doc = score()
    doc.sections[0]!.bars = Array.from({ length: 16 }, (_, i) => ({
      notes: {
        melody: [0, 1, 2, 3].map((k) => ({ pitch: 60 + ((i + k) % 12), dur: { base: 4 } })),
      },
    }))
    const { host, controller, key, surface, resize } = await open(doc)
    const systemOf = (input: Element) => input.closest('.music-system')!.getAttribute('data-system')
    controller.select({ section: 'a', bar: 12, note: 1 })
    flushSync()
    surface.focus()
    key('l')
    const input = await field(host)
    const before = systemOf(input)
    input.value = 'Hel'
    input.setSelectionRange(3, 3)
    input.dispatchEvent(new InputEvent('input', { bubbles: true }))
    flushSync()
    // a narrower window puts fewer bars on a line: the field's note moves to a later system
    // (at Fit width, 300 px is 50 %: the systems are laid out for 600 px instead of 1,100)
    resize(300)
    await vi.waitFor(() => {
      const moved = host.querySelector('.music-lyric-field')
      expect(moved).not.toBeNull()
      expect(systemOf(moved!)).not.toBe(before)
    })
    const now = host.querySelector<HTMLInputElement>('.music-lyric-field')!
    expect(now.value).toBe('Hel')
    expect(document.activeElement).toBe(now)
    // the caret stays after the typed letters, so the next letter adds to them
    expect([now.selectionStart, now.selectionEnd]).toEqual([3, 3])
    expect(controller.doc.sections[0]!.bars[11]!.notes.melody![0]!.lyric).toBeUndefined()
    now.value = 'Hello'
    key('Enter', {}, now)
    expect(controller.doc.sections[0]!.bars[11]!.notes.melody![0]!.lyric).toEqual([
      { text: 'Hello', version: 'en' },
    ])
  })

  it('Enter, Escape and a press outside close the field when its note has become a rest', async () => {
    const { host, controller, key, surface } = await open()
    const rest = (note: number) => {
      // an outside agent (the live surface) turns the field's note into a rest
      const result = controller.apply([
        { op: 'setNote', section: 'a', bar: 1, note, track: 'melody', pitch: null },
      ])
      expect('failure' in result).toBe(false)
      flushSync()
    }
    surface.focus()
    for (const [note, leave] of [
      [1, 'Enter'],
      [2, 'Escape'],
      [3, 'press'],
    ] as const) {
      controller.select({ section: 'a', bar: 1, note })
      flushSync()
      key('l')
      const input = await field(host)
      expect(input.getAttribute('aria-label')).toBe(label(1, 1, note))
      input.value = 'la'
      rest(note)
      if (leave === 'press') {
        document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
        flushSync()
      } else key(leave, {}, input)
      expect(host.querySelector('.music-lyric-field')).toBeNull()
      surface.focus()
    }
  })

  it('the lyrics field acts on input events without key codes (on-screen keyboards)', async () => {
    const { host, controller, key, surface } = await open()
    surface.focus()
    key('ArrowRight')
    key('l')
    let input = await field(host)
    const type = (value: string) => {
      input.value = value
      input.dispatchEvent(new InputEvent('input', { bubbles: true }))
      flushSync()
    }
    type('Twin-')
    input = await field(host)
    expect(input.getAttribute('aria-label')).toBe(label(1, 1, 2))
    expect(input.value).toBe('')
    type('kle twin-kle')
    input = await field(host)
    expect(lyrics(controller, 1)).toEqual([
      '1:Twin(begin)',
      '1:kle(end)',
      '1:twin(begin)',
      '1:kle(end)',
    ])
    expect(input.getAttribute('aria-label')).toBe(label(1, 2, 1))
    // the phrase was one step
    key('Escape', {}, input)
    key('z', { ctrlKey: true })
    expect(lyrics(controller, 1)).toEqual(['1:Twin(begin)', '', '', ''])
  })
})

describe('music pinch', () => {
  it('music pinch: a second finger writes, adds or drags no note', async () => {
    const doc = score()
    doc.sections[0]!.bars[1]!.notes.melody = [{ pitch: null, dur: { base: 1 } }]
    const { host, controller, actualSize } = await open(doc)
    await actualSize()
    const svg = host.querySelector('.music-system-svg')!
    const fire = (type: string, id: number, x: number, y: number, pointerType = 'touch') => {
      svg.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: id,
          pointerType,
          button: 0,
          clientX: x,
          clientY: y,
        }),
      )
      flushSync()
    }
    /** the middle of a note's box, from its selection mark */
    const centre = (bar: number, note: number) => {
      controller.select({ section: 'a', bar, note })
      flushSync()
      const mark = host.querySelector<HTMLElement>('.music-selected.focus')!
      const [left, top, width, height] = ['left', 'top', 'width', 'height'].map((k) =>
        Number.parseFloat(mark.style.getPropertyValue(k)),
      )
      controller.select(null)
      flushSync()
      return { x: left! + width! / 2, y: top! + height! / 2, top: top!, height: height! }
    }
    const saved = () => JSON.stringify(controller.doc)
    const unchanged = (what: () => void) => {
      const before = saved()
      what()
      expect(saved()).toBe(before)
    }
    const changes = (what: () => void) => {
      const before = saved()
      what()
      expect(saved()).not.toBe(before)
      controller.undo()
      flushSync()
      expect(saved()).toBe(before)
    }
    const rest = centre(2, 1)
    const far = centre(3, 4)
    // a notehead: where a mouse hover finds one
    const note = centre(1, 2)
    let head = -1
    for (let y = note.top; y <= note.top + note.height && head < 0; y++) {
      fire('pointermove', 9, note.x, y, 'mouse')
      if (svg.classList.contains('over-head')) head = y
    }
    fire('pointerleave', 9, 0, 0, 'mouse')
    expect(head).toBeGreaterThan(0)

    // a first tap selects the rest, a second tap on it writes a note with one finger
    // (Click to write), not as a pinch's second finger
    unchanged(() => {
      fire('pointerdown', 1, rest.x, rest.y)
      fire('pointerup', 1, rest.x, rest.y)
    })
    changes(() => {
      fire('pointerdown', 1, rest.x, rest.y)
      fire('pointerup', 1, rest.x, rest.y)
    })
    controller.select({ section: 'a', bar: 2, note: 1 })
    flushSync()
    unchanged(() => {
      fire('pointerdown', 1, far.x, far.y)
      fire('pointerdown', 2, rest.x, rest.y)
      fire('pointerup', 2, rest.x, rest.y)
      fire('pointerup', 1, far.x, far.y)
    })
    // a notehead dragged up or down moves the note; finger 1 moving drags nothing
    changes(() => {
      fire('pointerdown', 1, note.x, head)
      fire('pointermove', 1, note.x, head + 20)
      fire('pointerup', 1, note.x, head + 20)
    })
    unchanged(() => {
      fire('pointerdown', 1, far.x, head)
      fire('pointerdown', 2, note.x, head)
      fire('pointermove', 1, far.x, head + 20)
      fire('pointerup', 1, far.x, head + 20)
      fire('pointerup', 2, note.x, head)
    })
    // a long press at a note's column adds a chord note, not as a pinch's second finger
    vi.useFakeTimers()
    try {
      changes(() => {
        fire('pointerdown', 1, note.x, head - 15)
        vi.advanceTimersByTime(600)
        flushSync()
        fire('pointerup', 1, note.x, head - 15)
      })
      unchanged(() => {
        fire('pointerdown', 1, far.x, far.y)
        fire('pointerdown', 2, note.x, head - 15)
        vi.advanceTimersByTime(600)
        flushSync()
        fire('pointerup', 2, note.x, head - 15)
        fire('pointerup', 1, far.x, far.y)
      })
    } finally {
      vi.useRealTimers()
    }
  })
})
