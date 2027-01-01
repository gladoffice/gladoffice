// SPDX-License-Identifier: Apache-2.0
import { flushSync } from 'svelte'
import { describe, expect, it, vi } from 'vitest'
import { newScore } from '@gladoffice/music-core'
import { SoundOutputError } from '@gladoffice/platform/sound-output'
import { Player } from '../src/player.svelte'
import { open, setupEditor, unmountAll } from './editor-open'
import { pick } from './select-helpers'

vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  loadNotationFont: async () => {},
}))
const loaded = vi.hoisted(() => vi.fn())
vi.mock('../src/midi-in', async (original) => {
  loaded()
  return original()
})
setupEditor()

class Keyboard extends EventTarget {
  play(status: number, pitch: number, velocity = 80) {
    const event = Object.assign(new Event('midimessage'), {
      data: Uint8Array.of(status, pitch, velocity),
    })
    flushSync(() => this.dispatchEvent(event))
    return event.timeStamp
  }
}

function devices() {
  const keys = new Keyboard()
  const inputs = new Map([['first', keys]])
  const access = Object.assign(new EventTarget(), { inputs })
  const request = vi.fn(async () => access)
  vi.stubGlobal(
    'navigator',
    Object.assign(Object.create(navigator), { requestMIDIAccess: request }),
  )
  return { keys, inputs, access, request }
}

async function song(player?: Player) {
  const ui = await open(newScore(), player)
  const toggle = ui.button('MIDI keyboard')
  const press = async () => {
    flushSync(() => toggle.click())
    await vi.dynamicImportSettled()
    flushSync()
  }
  const notes = () => ui.controller.doc.sections[0]!.bars[0]!.notes.melody!
  const status = () => ui.host.querySelector('.music-live')?.textContent
  return { ...ui, toggle, press, notes, status }
}

it('MIDI access is never asked for before the press', async () => {
  const { request } = devices()
  const { press, toggle, controller } = await song()
  await vi.dynamicImportSettled()
  expect(loaded).not.toHaveBeenCalled()
  expect(request).not.toHaveBeenCalled()
  expect(toggle.getAttribute('aria-pressed')).toBe('false')
  await press()
  expect(loaded).toHaveBeenCalledOnce()
  await vi.waitFor(() => expect(request.mock.calls).toEqual([[]]), { timeout: 15_000 })
  flushSync(() => controller.replace(newScore()))
  expect(toggle.getAttribute('aria-pressed')).toBe('false')
})

it('a key writes at the cursor and advances', async () => {
  const { keys } = devices()
  const { press, key, controller, notes } = await song()
  key('ArrowRight')
  key('5')
  key('ArrowRight')
  await press()
  keys.play(0x9f, 65, 1)
  expect(notes()[1]).toEqual({ pitch: 65, dur: { base: 4 } })
  expect(controller.selection?.focus.note).toBe(3)
  key('z', { ctrlKey: true })
  expect(notes()[1]?.pitch).toBeNull()
})

it('keys held together make one chord', async () => {
  const { keys } = devices()
  const { press, notes, controller } = await song()
  await press()
  keys.play(0x90, 60)
  keys.play(0x90, 64)
  keys.play(0x80, 60)
  keys.play(0x90, 67)
  expect(notes()[0]).toMatchObject({ pitch: 60, chord: [64, 67] })
  expect(controller.selection?.focus.note).toBe(2)
  keys.play(0x80, 64)
  keys.play(0x80, 67)
  keys.play(0x90, 69)
  expect(notes()[1]?.pitch).toBe(69)
})

it('note-on with velocity 0 ends a note', async () => {
  const { keys } = devices()
  const { press, notes } = await song()
  await press()
  keys.play(0x93, 62)
  keys.play(0x93, 62, 0)
  keys.play(0x93, 65)
  expect(
    notes()
      .slice(0, 2)
      .map((n) => n.pitch),
  ).toEqual([62, 65])
})

it('an input plugged in later is heard', async () => {
  const { access, inputs, keys } = devices()
  inputs.clear()
  const { press, notes, toggle, status } = await song()
  await press()
  expect(status()).toContain('No MIDI keyboard is connected.')
  expect(toggle.getAttribute('aria-pressed')).toBe('true')
  inputs.set('first', keys)
  flushSync(() => access.dispatchEvent(new Event('statechange')))
  expect(status()).not.toContain('No MIDI keyboard is connected.')
  keys.play(0x90, 60)
  const second = new Keyboard()
  inputs.set('second', second)
  access.dispatchEvent(new Event('statechange'))
  second.play(0x90, 64)
  expect(notes()[0]).toMatchObject({ pitch: 60, chord: [64] })
  inputs.clear()
  flushSync(() => access.dispatchEvent(new Event('statechange')))
  expect(status()).toContain('No MIDI keyboard is connected.')
  inputs.set('second', second)
  access.dispatchEvent(new Event('statechange'))
  second.play(0x90, 65)
  expect(notes()[1]?.pitch).toBe(65)
})

it('refusal says so and turns the toggle off', async () => {
  const { request } = devices()
  request.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'))
  const { press, toggle, status } = await song()
  await press()
  expect(status()).toContain('The browser did not allow MIDI devices.')
  expect(toggle.getAttribute('aria-pressed')).toBe('false')
})

it('turning it off or closing the song stops listening', async () => {
  const { keys, access } = devices()
  const { press, controller } = await song()
  await press()
  await press()
  access.dispatchEvent(new Event('statechange'))
  keys.play(0x90, 60)
  expect(controller.canUndo).toBe(false)
  await press()
  keys.play(0x90, 61)
  const before = controller.doc
  unmountAll()
  access.dispatchEvent(new Event('statechange'))
  keys.play(0x90, 62)
  expect(controller.doc).toBe(before)
})

it('a background tab, text field, dialog, read-only song or melody take blocks entry', async () => {
  const { keys } = devices()
  const player = new Player()
  const { press, controller, host, notes } = await song(player)
  await press()
  const field = host.appendChild(document.createElement('input'))
  field.focus()
  keys.play(0x90, 61)
  const dialog = host.appendChild(document.createElement('dialog'))
  dialog.open = true
  dialog.appendChild(document.createElement('button')).focus()
  keys.play(0x90, 62)
  dialog.remove()
  controller.readOnly = true
  keys.play(0x90, 63)
  controller.readOnly = false
  controller.taking = 'Record melody'
  keys.play(0x90, 64)
  controller.taking = null
  player.front = false
  keys.play(0x90, 65)
  expect(controller.canUndo).toBe(false)
  player.front = true
  keys.play(0x90, 66)
  expect(notes()[0]?.pitch).toBe(66)
  keys.play(0x80, 66)
  keys.play(0x90, 67)
  expect(notes()[1]?.pitch).toBe(67)
  player.dispose()
})

describe('Record', () => {
  async function take() {
    const { keys } = devices()
    const player = new Player()
    const at = { now: 0 as number | null }
    vi.spyOn(player, 'play').mockImplementation(async () => void (player.playing = true))
    vi.spyOn(player, 'positionAt').mockImplementation(() => at.now)
    const ui = await song(player)
    await ui.press()
    const record = () => flushSync(() => ui.button('Record').click())
    /** a short key at this time of the song */
    const play = (pitch: number, start: number | null) => {
      at.now = start
      keys.play(0x90, pitch, 127)
      keys.play(0x80, pitch)
    }
    const { bpm } = ui.controller.doc.global
    return { ...ui, player, keys, at, record, play, beat: 60 / bpm }
  }

  it('ends and says so when the browser opens no sound output', async () => {
    const { player, record, controller, status } = await take()
    vi.mocked(player.play).mockImplementation(async () => {
      player.playing = true
      await Promise.resolve()
      player.stop()
      throw new SoundOutputError()
    })
    record()
    await vi.waitFor(() => expect(status()).toContain('Connect speakers or headphones'))
    expect(controller.recording).toBe(false)
    player.dispose()
  })

  it('counts in, writes the take as one undo step and restores the metronome', async () => {
    const { player, record, play, beat, notes, controller, key, button } = await take()
    record()
    expect(player.metronome).toEqual({ on: true, countIn: 1 })
    expect(button('Record').getAttribute('aria-pressed')).toBe('true')
    // before any sound, and in the count-in
    play(50, null)
    play(52, -beat)
    play(60, 0.02)
    play(64, beat)
    expect(controller.canUndo).toBe(false)
    record()
    expect(player.playing).toBe(false)
    expect(player.metronome).toEqual({ on: false, countIn: 0 })
    const pitches = () => (notes() ?? []).flatMap((n) => (n.pitch === null ? [] : [n.pitch]))
    expect(pitches()).toEqual([60, 64])
    key('z', { ctrlKey: true })
    expect(pitches()).toEqual([])
    expect(controller.canUndo).toBe(false)
    player.dispose()
  })

  it('the take goes to the grid picked beside Record', async () => {
    const { player, record, play, beat, notes, host } = await take()
    const grid = host.querySelector<HTMLElement>('[data-command="music.recordGrid"]')!
    pick(grid, '8')
    record()
    play(60, 0.3 * beat)
    record()
    // a sixteenth's grid would start it a quarter of a beat in
    expect(notes()[0]).toMatchObject({ pitch: null, dur: { base: 8 } })
    expect(notes()[1]).toMatchObject({ pitch: 60 })
    pick(grid, '16')
    player.dispose()
  })

  it('a key is as long as the song that sounded under it', async () => {
    const { player, record, keys, at, beat, notes } = await take()
    record()
    at.now = 0
    keys.play(0x90, 60)
    at.now = beat
    keys.play(0x80, 60)
    record()
    expect(notes()[0]).toMatchObject({ pitch: 60, dur: { base: 4 } })
    player.dispose()
  })

  it('Escape, another song and nothing played write nothing', async () => {
    const { player, record, play, controller } = await take()
    record()
    play(60, 0)
    flushSync(() =>
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })),
    )
    expect(controller.recording).toBe(false)
    record()
    record()
    expect(controller.canUndo).toBe(false)
    record()
    play(60, 0)
    flushSync(() => controller.replace(newScore()))
    expect(controller.recording).toBe(false)
    expect(controller.canUndo).toBe(false)
    player.dispose()
  })

  it('the song is locked while a take runs, and the tab asks before it closes', async () => {
    const { player, record, controller, status, key, button } = await take()
    key('ArrowRight')
    record()
    expect(controller.taking).toBe('Record')
    expect(controller.apply([{ op: 'setGlobal', bpm: 90 }])).toHaveProperty('failure')
    key('c')
    expect(status()).toContain('Stop recording to edit the song.')
    expect((button('Loop') as HTMLButtonElement).disabled).toBe(true)
    record()
    expect(controller.taking).toBeNull()
    expect(controller.apply([{ op: 'setGlobal', bpm: 90 }])).not.toHaveProperty('failure')
    player.dispose()
  })

  it('starts at a bar picked by its number', async () => {
    const { player, record, pick, beat } = await take()
    pick(2)
    record()
    expect(player.play).toHaveBeenLastCalledWith(expect.closeTo(8 * beat))
    record()
    player.dispose()
  })

  it('stopping playback ends the take and keeps it', async () => {
    const { player, record, play, notes, controller } = await take()
    record()
    play(67, 0)
    flushSync(() => player.stop())
    expect(controller.recording).toBe(false)
    expect(notes()[0]?.pitch).toBe(67)
    player.dispose()
  })
})

it('parses only note messages on any channel and normalizes velocity', async () => {
  const { parseMidi } = await import('../src/midi-in')
  const parse = (...bytes: number[]) => parseMidi(Uint8Array.from(bytes))
  expect(parse(0x9f, 60, 127)).toEqual({ type: 'on', pitch: 60, vel: 1 })
  expect(parse(0x80, 65, 50)).toEqual({ type: 'off', pitch: 65, vel: 50 / 127 })
  expect(parse(0x93, 60, 0)).toEqual({ type: 'off', pitch: 60, vel: 0 })
  expect(parse(0xb0, 64, 127)).toBeNull()
  expect(parse(0xf8)).toBeNull()
  expect(parse(0x90, 60)).toBeNull()
})

it('forwards the event timestamp and removes all listeners on close', async () => {
  const { openMidi } = await import('../src/midi-in')
  const { keys, access } = devices()
  const heard = vi.fn()
  const connected = vi.fn()
  const input = await openMidi(heard, connected)
  const time = keys.play(0x94, 60, 75)
  expect(heard.mock.calls[0]?.[0]).toEqual({ type: 'on', pitch: 60, vel: 75 / 127, time })
  input.close()
  access.dispatchEvent(new Event('statechange'))
  keys.play(0x84, 60)
  expect(heard).toHaveBeenCalledOnce()
  expect(connected).toHaveBeenCalledOnce()
})
