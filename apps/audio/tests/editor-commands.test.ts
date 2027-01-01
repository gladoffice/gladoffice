// SPDX-License-Identifier: Apache-2.0
// The Audio editor's toolbar buttons, keys and Save As formats, each checked by the sound it
// leaves (docs/spec/audio.md, Editor, Keys, Formats).
import { describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { readWav } from '@gladoffice/audio-core'
import {
  RATE,
  button,
  click,
  controls,
  nameOf,
  open,
  pickNext,
  press,
  ramp,
  saved,
  selectFrames,
  setup,
  shownLength,
  soundFile,
  sources,
  stubDecoder,
  ui,
} from './harness'

setup()

const near = (a: Float32Array, b: Float32Array) => {
  expect(a.length).toBe(b.length)
  for (let i = 0; i < a.length; i += 97) expect(a[i]).toBeCloseTo(b[i]!, 4)
}

async function rampOpen(seconds = 2) {
  const left = ramp(seconds)
  await open(soundFile([left, left.slice()]))
  return left
}

/** a 1 s ramp, then Import audio adds a second track "music": 2 s at a constant 0.25 */
async function withMusic() {
  const left = await rampOpen(1)
  stubDecoder([new Float32Array(2 * RATE).fill(0.25), new Float32Array(2 * RATE).fill(0.25)])
  pickNext(new File([new Uint8Array(8)], 'music.mp3', { type: 'audio/mpeg' }))
  click('toolbar.importAudio')
  await vi.waitFor(() => expect(ui.host.querySelectorAll('.au-track')).toHaveLength(2))
  return left
}

describe('audio editor commands', () => {
  it('the Delete button removes the selected part and Undo brings it back', async () => {
    const left = await rampOpen()
    selectFrames(4000, 8000)
    click('toolbar.delete')
    const [out] = await saved()
    expect(out!.length).toBe(2 * RATE - 4000)
    expect(out![4000]).toBeCloseTo(left[8000]!, 4)
    click('quick.undo')
    near((await saved())[0]!, left)
  })

  it('the Trim button keeps only the selected part', async () => {
    const left = await rampOpen()
    selectFrames(2000, 6000)
    click('toolbar.trim')
    near((await saved())[0]!, left.subarray(2000, 6000))
  })

  it('Copy then Paste at the cursor inserts the copied part there', async () => {
    const left = await rampOpen()
    selectFrames(0, 1000)
    click('toolbar.copy')
    selectFrames(5000, 5000)
    click('toolbar.paste')
    const [out] = await saved()
    expect(out!.length).toBe(2 * RATE + 1000)
    near(out!.subarray(5000, 6000), left.subarray(0, 1000))
    expect(out![6000]).toBeCloseTo(left[5000]!, 4)
  })

  it('the Silence button zeroes the selected part and keeps the length, Undo restores it', async () => {
    const left = await rampOpen()
    selectFrames(1000, 3000)
    click('toolbar.silence')
    const [out] = await saved()
    expect(out!.length).toBe(left.length)
    expect(out![2000]).toBe(0)
    expect(out![3000]).toBeCloseTo(left[3000]!, 4)
    click('quick.undo')
    near((await saved())[0]!, left)
    expect((await saved())[0]![2000]).toBeCloseTo(left[2000]!, 4)
  })

  it('the Cut button removes the selected part, the rest moves up, and Paste puts it back', async () => {
    const left = await rampOpen()
    selectFrames(4000, 8000)
    click('toolbar.cut')
    const [out] = await saved()
    // shorter by the selection; what followed it now starts where it began
    expect(out!.length).toBe(2 * RATE - 4000)
    expect(out![3999]).toBeCloseTo(left[3999]!, 4)
    expect(out![4000]).toBeCloseTo(left[8000]!, 4)
    near(out!.subarray(4000), left.subarray(8000))
    expect(shownLength()).toContain('Length 0:01.500')
    // the cut part is on the clipboard: Paste at the same place restores the sound
    expect(button('toolbar.paste')!.disabled).toBe(false)
    selectFrames(4000, 4000)
    click('toolbar.paste')
    near((await saved())[0]!, left)
  })

  it('Delete and Backspace remove the selection', async () => {
    await rampOpen()
    for (const key of ['Delete', 'Backspace']) {
      selectFrames(0, 2000)
      const before = (await saved())[0]!.length
      expect(press(key).defaultPrevented).toBe(true)
      expect((await saved())[0]!.length).toBe(before - 2000)
    }
  })

  it('Ctrl+X cuts the selection onto the clipboard, Ctrl+V pastes it back', async () => {
    const left = await rampOpen()
    selectFrames(1000, 3000)
    press('x', { ctrlKey: true })
    expect((await saved())[0]!.length).toBe(2 * RATE - 2000)
    expect(button('toolbar.paste')!.disabled).toBe(false)
    press('v', { ctrlKey: true })
    near((await saved())[0]!, left)
  })

  it('Ctrl+Y and Ctrl+Shift+Z redo what Ctrl+Z undid, and so does the Redo button', async () => {
    await rampOpen()
    const length = () => saved().then((c) => c[0]!.length)
    for (const redo of [
      () => press('y', { ctrlKey: true }),
      () => press('z', { ctrlKey: true, shiftKey: true }),
      () => click('quick.redo'),
    ]) {
      selectFrames(0, 1000)
      const before = await length()
      click('toolbar.delete')
      press('z', { ctrlKey: true })
      expect(await length()).toBe(before)
      redo()
      expect(await length()).toBe(before - 1000)
    }
  })

  it('Join appends the picked file to the selected track as one undo step', async () => {
    const left = await rampOpen(1)
    stubDecoder([new Float32Array(RATE).fill(0.25), new Float32Array(RATE).fill(0.25)])
    pickNext(new File([new Uint8Array(8)], 'more.mp3', { type: 'audio/mpeg' }))
    click('toolbar.join')
    await vi.waitFor(async () => expect((await saved())[0]!.length).toBe(2 * RATE), {
      timeout: 15000,
    })
    const [out] = await saved()
    near(out!.subarray(0, RATE), left)
    expect(out![RATE + 10]).toBeCloseTo(0.25, 4)
    click('quick.undo')
    expect((await saved())[0]!.length).toBe(RATE)
  })

  it('Import audio adds a track holding the decoded file', async () => {
    await rampOpen(1)
    stubDecoder([new Float32Array(2 * RATE).fill(0.25), new Float32Array(2 * RATE).fill(0.25)])
    pickNext(new File([new Uint8Array(8)], 'music.mp3', { type: 'audio/mpeg' }))
    click('toolbar.importAudio')
    await vi.waitFor(() => expect(ui.host.querySelectorAll('canvas.au-wave')).toHaveLength(2))
    expect(ui.host.textContent).toContain('music')
    // the mix holds both: the longer import sets the length
    expect(shownLength()).toContain('Length 0:02.000')
    expect((await saved())[0]!.length).toBe(2 * RATE)
  })

  it('Add track adds an empty "Track 2", the mix stays the same, and Undo removes it', async () => {
    const left = await rampOpen(1)
    const tracks = () => ui.host.querySelectorAll('.au-track')
    expect(tracks()).toHaveLength(1)
    click('toolbar.addTrack')
    expect(tracks()).toHaveLength(2)
    expect(tracks()[1]!.querySelector('.au-name')!.textContent).toBe('Track 2')
    near((await saved())[0]!, left)
    click('quick.undo')
    expect(tracks()).toHaveLength(1)
    expect(ui.host.textContent).not.toContain('Track 2')
    near((await saved())[0]!, left)
  })

  it('the Remove track button drops the track from the view and the saved mix, Undo brings it back', async () => {
    const left = await withMusic()
    const tracks = () => ui.host.querySelectorAll('.au-track')
    controls('track.remove')[1]!.click()
    flushSync()
    expect(tracks()).toHaveLength(1)
    expect(ui.host.textContent).not.toContain('music')
    // the mix is the first track alone: its own length, no 0.25 added
    near((await saved())[0]!, left)
    click('quick.undo')
    expect(tracks()).toHaveLength(2)
    expect(ui.host.textContent).toContain('music')
    const [out] = await saved()
    expect(out!.length).toBe(2 * RATE)
    expect(out![500]).toBeCloseTo(left[500]! + 0.25, 3)
  })

  it('the Mute button leaves its track out of the saved mix, shows pressed, and Undo unmutes', async () => {
    const left = await withMusic()
    const mute = () => controls('track.mute')[1]!
    expect(mute().getAttribute('aria-pressed')).toBe('false')
    // both tracks heard: the first plus 0.25
    expect((await saved())[0]![500]).toBeCloseTo(left[500]! + 0.25, 3)
    mute().click()
    flushSync()
    expect(mute().getAttribute('aria-pressed')).toBe('true')
    expect(controls('track.mute')[0]!.getAttribute('aria-pressed')).toBe('false')
    // the saved samples are the first track alone, silence where only the muted one played
    const [out] = await saved()
    near(out!.subarray(0, RATE), left)
    for (let i = RATE; i < out!.length; i += 97) expect(out![i]).toBe(0)
    click('quick.undo')
    expect(mute().getAttribute('aria-pressed')).toBe('false')
    expect((await saved())[0]![500]).toBeCloseTo(left[500]! + 0.25, 3)
  })

  it("a track's volume slider sets the level it mixes at", async () => {
    const left = await rampOpen(1)
    const slider = controls<HTMLInputElement>('track.volume')[0]!
    slider.value = '0.5'
    slider.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
    const [out] = await saved()
    expect(out![500]).toBeCloseTo(left[500]! * 0.5, 3)
  })

  it('an edit made while a save encodes stays unsaved after the shell adopts that save', async () => {
    const left = await rampOpen(1)
    const volume = (value: string) => {
      const slider = controls<HTMLInputElement>('track.volume')[0]!
      slider.value = value
      slider.dispatchEvent(new Event('change', { bubbles: true }))
      flushSync()
    }
    volume('0.5')
    // a plain Save (the shortcut that hands back the last save when nothing changed)
    const file = await ui.handle!.save()
    // the edit lands after the mix was taken, before the shell reports the save adopted
    volume('0.25')
    ui.handle!.saved!(file)
    expect(ui.ctx.onDirty).toHaveBeenLastCalledWith(true)
    const again = await ui.handle!.save()
    expect(again.bytes).not.toBe(file.bytes)
    expect(readWav(again.bytes).channels[0]![500]).toBeCloseTo(left[500]! * 0.25, 3)
  })

  const setVolume = (value: string) => {
    const slider = controls<HTMLInputElement>('track.volume')[0]!
    slider.value = value
    slider.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
  }

  it('an edit made while a save writes keeps the tab unsaved', async () => {
    // the shell hears every edit, also one made while the sound is already unsaved
    await rampOpen(1)
    setVolume('0.5')
    await ui.handle!.save()
    vi.mocked(ui.ctx.onDirty).mockClear()
    setVolume('0.25')
    expect(ui.ctx.onDirty).toHaveBeenCalledWith(true)
  })

  it('an edit made while an unchanged file is saved stays unsaved', async () => {
    const left = await rampOpen(1)
    // nothing changed: Save hands back the opened file, with its revision (shell.md, Save state)
    const file = await ui.handle!.save()
    expect(file).toEqual({ ...ui.ctx.file, rev: expect.any(Number) })
    expect(file.bytes).toBe(ui.ctx.file!.bytes)
    setVolume('0.5')
    ui.handle!.saved!(file)
    expect(ui.ctx.onDirty).toHaveBeenLastCalledWith(true)
    const again = await ui.handle!.save()
    expect(readWav(again.bytes).channels[0]![500]).toBeCloseTo(left[500]! * 0.5, 3)
  })

  it('an edit undone before Save gives the opened bytes back, a float sample over 1 kept', async () => {
    // Codex r15 P2.3: back at the opened place in the history, Save writes the file as it
    // came (a float WAV is never mixed again into 24-bit PCM, which clips 1.25)
    const frames = RATE / 10
    const bytes = new Uint8Array(44 + frames * 4)
    const view = new DataView(bytes.buffer)
    const text = (at: number, s: string) =>
      [...s].forEach((c, i) => (bytes[at + i] = c.charCodeAt(0)))
    text(0, 'RIFF')
    view.setUint32(4, bytes.length - 8, true)
    text(8, 'WAVEfmt ')
    view.setUint32(16, 16, true)
    view.setUint16(20, 3, true) // IEEE float
    view.setUint16(22, 1, true)
    view.setUint32(24, RATE, true)
    view.setUint32(28, RATE * 4, true)
    view.setUint16(32, 4, true)
    view.setUint16(34, 32, true)
    text(36, 'data')
    view.setUint32(40, frames * 4, true)
    for (let i = 0; i < frames; i++) view.setFloat32(44 + i * 4, i === 10 ? 1.25 : 0.1, true)
    const file = { ...soundFile([ramp(0.1)], 'float.wav'), bytes }
    await open(file)
    setVolume('0.5')
    click('quick.undo')
    const again = await ui.handle!.save()
    expect(again.bytes).toBe(file.bytes)
    ui.handle!.saved!(again)
    expect((await ui.handle!.save()).bytes).toBe(file.bytes)
  })

  it('a save the shell adopts as a copy of its bytes (an outside agent) still marks only what it mixed', async () => {
    const left = await rampOpen(1)
    setVolume('0.5')
    const file = await ui.handle!.save({ agent: true })
    setVolume('0.25')
    ui.handle!.saved!({ ...file, bytes: file.bytes.slice() })
    expect(ui.ctx.onDirty).toHaveBeenLastCalledWith(true)
    const again = await ui.handle!.save()
    expect(readWav(again.bytes).channels[0]![500]).toBeCloseTo(left[500]! * 0.25, 3)
  })

  it('a save the shell adopts after its snapshot was dropped never comes back as the unchanged file', async () => {
    const left = await rampOpen(1)
    setVolume('0.5')
    const agentFile = await ui.handle!.save({ agent: true })
    setVolume('0.25')
    // two Duplicate tab copies push the agent's snapshot out
    await ui.handle!.save()
    await ui.handle!.save()
    // back to the sound as opened: clean against the old baseline
    click('quick.undo')
    click('quick.undo')
    ui.handle!.saved!({ ...agentFile, bytes: agentFile.bytes.slice() })
    expect(ui.ctx.onDirty).toHaveBeenLastCalledWith(true)
    const again = await ui.handle!.save()
    expect(readWav(again.bytes).channels[0]![500]).toBeCloseTo(left[500]!, 3)
  })

  it('the Ducking button turns ducking on with settings and off again', async () => {
    await rampOpen(1)
    click('toolbar.addTrack')
    const duck = () => controls('track.ducking')[0]!
    duck().click()
    flushSync()
    expect(duck().getAttribute('aria-pressed')).toBe('true')
    const fields = () =>
      ui.host.querySelectorAll<HTMLInputElement>('[data-command^="track.duckingSettings."]')
    await vi.waitFor(() => expect(fields().length).toBe(3))
    // its settings: amount, attack and release, each an undoable change
    expect(fields()[0]!.value).toBe('12')
    fields()[0]!.value = '20'
    fields()[0]!.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
    expect(fields()[0]!.value).toBe('20')
    click('quick.undo')
    expect(fields()[0]!.value).toBe('12')
    duck().click()
    flushSync()
    expect(duck().getAttribute('aria-pressed')).toBe('false')
    expect(fields()).toHaveLength(0)
    // two undo steps take it back to off, then on
    click('quick.undo')
    expect(duck().getAttribute('aria-pressed')).toBe('true')
  })

  it('the curve button shows the lane, whose points are undoable changes of the track', async () => {
    await rampOpen(1)
    const curves = () => controls('track.curves')[0]!
    curves().click()
    flushSync()
    expect(curves().getAttribute('aria-pressed')).toBe('true')
    const lane = () => ui.host.querySelector<SVGElement>('.curve-lane svg')!
    await vi.waitFor(() => expect(lane()).toBeTruthy())
    const points = () => lane().querySelectorAll('circle')
    expect(points()).toHaveLength(0)
    lane().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    flushSync()
    expect(points()).toHaveLength(1)
    points()[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    flushSync()
    expect(points()[0]!.getAttribute('aria-valuetext')).toBe('0:00.000, -1 dB')
    click('quick.undo')
    expect(points()[0]!.getAttribute('aria-valuetext')).toBe('0:00.000, 0 dB')
    click('quick.undo')
    expect(points()).toHaveLength(0)
  })

  it('Space on the editor starts playback and Stop ends it', async () => {
    await rampOpen(1)
    press(' ')
    expect(sources.some((s) => s.started)).toBe(true)
    expect(nameOf(button('transport.play'))).toBe('Pause')
    click('transport.stop')
    expect(sources.every((s) => !s.started || s.stopped)).toBe(true)
    expect(nameOf(button('transport.play'))).toBe('Play')
    expect(ui.host.querySelector('[aria-label="Position"]')?.textContent).toBe('0:00.000')
  })

  it('Zoom in halves and Zoom out doubles the time a pixel shows', async () => {
    await rampOpen(2)
    selectFrames(0, 0)
    const canvas = ui.host.querySelector<HTMLCanvasElement>('canvas.au-wave')!
    const span = () => {
      const pointer = (type: string, x: number) => {
        const event = new MouseEvent(type, { bubbles: true, button: 0 }) as PointerEvent
        Object.defineProperty(event, 'offsetX', { value: x })
        canvas.dispatchEvent(event)
      }
      pointer('pointerdown', 0)
      pointer('pointermove', 800)
      pointer('pointerup', 800)
      flushSync()
      return ui.host.querySelector('.au-transport')!.textContent!
    }
    // 800 px at one frame a pixel: 0.1 s
    expect(span()).toContain('0:00.100')
    click('toolbar.zoomOut')
    expect(span()).toContain('0:00.200')
    click('toolbar.zoomIn')
    click('toolbar.zoomIn')
    expect(span()).toContain('0:00.050')
  })

  it('Ctrl+wheel zooms in and out around the pointer, the wheel scrolls', async () => {
    await rampOpen(2)
    // a 1:1 view: one frame a pixel
    selectFrames(0, 0)
    const canvas = ui.host.querySelector<HTMLCanvasElement>('canvas.au-wave')!
    const wheel = (deltaY: number, ctrlKey: boolean) => {
      const event = new WheelEvent('wheel', { deltaY, ctrlKey, bubbles: true, cancelable: true })
      Object.defineProperty(event, 'offsetX', { value: 0 })
      canvas.dispatchEvent(event)
      flushSync()
      return event
    }
    // read the zoom through a selection drawn over pixels 0–100
    const span = () => {
      const pointer = (type: string, x: number) => {
        const event = new MouseEvent(type, { bubbles: true, button: 0 }) as PointerEvent
        Object.defineProperty(event, 'offsetX', { value: x })
        canvas.dispatchEvent(event)
      }
      pointer('pointerdown', 0)
      pointer('pointermove', 100)
      pointer('pointerup', 100)
      flushSync()
      return ui.host.querySelector('.au-transport')!.textContent!
    }
    expect(span()).toContain('0:00.013')
    expect(wheel(100, true).defaultPrevented).toBe(true)
    expect(span()).toContain('0:00.016')
    wheel(-100, true)
    expect(span()).toContain('0:00.013')
  })
})

describe('audio Save As', () => {
  it('WAV 24-bit writes 24-bit samples that read back', async () => {
    const left = await rampOpen(1)
    const file = await ui.handle!.save({ format: 'wav24' })
    expect(file.name).toBe('voice.wav')
    const wav = readWav(file.bytes)
    expect(new DataView(file.bytes.buffer, file.bytes.byteOffset).getUint16(34, true)).toBe(24)
    expect(wav.sampleRate).toBe(RATE)
    for (let i = 0; i < left.length; i += 101) expect(wav.channels[0]![i]).toBeCloseTo(left[i]!, 5)
  })
})
