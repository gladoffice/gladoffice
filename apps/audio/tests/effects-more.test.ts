// SPDX-License-Identifier: Apache-2.0
// The Beta effects of the Effects menu, applied through their dialogs and checked by the
// sound they leave (docs/spec/audio.md, More effects).
import { describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import {
  RATE,
  applyEffect,
  click,
  controls,
  effectDialog,
  open,
  ui,
  saved,
  selectFrames,
  setup,
  sine,
  soundFile,
} from './harness'

setup()

const peak = (x: Float32Array, from = 0, to = x.length) => {
  let m = 0
  for (let i = from; i < to; i++) m = Math.max(m, Math.abs(x[i]!))
  return m
}

async function withSound(left: Float32Array) {
  await open(soundFile([left, left.slice()]))
  return left
}

/** the label text and the unit drawn inside the field, of each field whose command starts so */
const units = (within: ParentNode, command: string) =>
  [...within.querySelectorAll<HTMLInputElement>(`input[data-command^="${command}"]`)].map(
    (input) => [
      input.closest('label')!.firstChild!.textContent!.trim(),
      input.getAttribute('aria-describedby')
        ? document.getElementById(input.getAttribute('aria-describedby')!)?.textContent
        : undefined,
    ],
  )

describe('audio Effects menu, more effects', () => {
  it('audio: the fields with a unit show s, ms or % inside, never in their label', async () => {
    await withSound(sine(440, 1, 0.5))
    for (const [command, fields] of [
      ['effect.crossfade', [['Length', 's']]],
      ['effect.removeSilence', [['Minimum length', 's']]],
      ['effect.tempo', [['Speed', '%']]],
      ['effect.changeSpeed', [['Speed', '%']]],
      [
        'effect.reverb',
        [
          ['Room size', '%'],
          ['Damping', '%'],
          ['Mix', '%'],
        ],
      ],
      [
        'effect.echo',
        [
          ['Delay', 's'],
          ['Decay', '%'],
        ],
      ],
      ['effect.declick', [['Longest click', 'ms']]],
    ] as const) {
      const shown = await effectDialog(command)
      expect(units(shown, 'dialog.effect.param.'), command).toEqual(
        expect.arrayContaining(fields.map((field) => [...field])),
      )
      click('dialog.effect.cancel')
    }
    let dialog = await effectDialog('effect.compressor')
    expect(units(dialog, 'dialog.effect.param.')).toEqual(
      expect.arrayContaining([
        ['Attack', 'ms'],
        ['Release', 'ms'],
      ]),
    )
    // a value typed in seconds is taken in the field's ms
    const attack = dialog.querySelector<HTMLInputElement>(
      '[data-command="dialog.effect.param.attackMs"]',
    )!
    attack.value = '0.05 s'
    attack.dispatchEvent(new Event('input', { bubbles: true }))
    attack.dispatchEvent(new FocusEvent('blur'))
    flushSync()
    expect(attack.value).toBe('50')
    click('dialog.effect.cancel')
    dialog = await effectDialog('effect.limiter')
    expect(units(dialog, 'dialog.effect.param.')).toContainEqual(['Release', 'ms'])
    click('dialog.effect.cancel')
    click('toolbar.addTrack')
    controls('track.ducking')[0]!.click()
    await vi.waitFor(() =>
      expect(units(ui.host, 'track.duckingSettings.')).toEqual([
        ['Amount (dB)', undefined],
        ['Attack', 's'],
        ['Release', 's'],
      ]),
    )
  })

  it('Compressor and Limiter apply from the Effects menu as one undo step', async () => {
    await withSound(sine(440, 2, 1))
    selectFrames(0, RATE)
    // Threshold, Ratio, Attack, Release, Makeup gain
    await applyEffect('effect.compressor', [-20, 4, 0.1, 2000, 0])
    let [out] = await saved()
    expect(20 * Math.log10(peak(out!, RATE / 2, RATE))).toBeCloseTo(-15, 0)
    expect(peak(out!, RATE + 100)).toBeCloseTo(1, 2)
    // Input gain, Ceiling, Release: on the whole track
    selectFrames(0, 0)
    await applyEffect('effect.limiter', [6, -3, 50])
    ;[out] = await saved()
    // 24-bit rounding may land one step above
    expect(peak(out!)).toBeLessThanOrEqual(10 ** (-3 / 20) + 1e-6)
    click('quick.undo')
    ;[out] = await saved()
    expect(peak(out!, RATE + 100)).toBeCloseTo(1, 2)
  })

  it('Reverb rings into the selected silence after a sound and Echo repeats it', async () => {
    // half a second of tone, then silence
    const left = new Float32Array(2 * RATE)
    left.set(sine(440, 0.5, 0.5))
    await withSound(left)
    // Room size, Damping, Mix
    await applyEffect('effect.reverb', [80, 50, 50])
    let [out] = await saved()
    expect(peak(out!, RATE / 2 + 400, RATE)).toBeGreaterThan(0.001)
    click('quick.undo')
    // Delay, Decay: the tone comes back a second later at half its level
    await applyEffect('effect.echo', [1, 50])
    ;[out] = await saved()
    expect(peak(out!, RATE + 100, RATE + RATE / 2 - 100)).toBeCloseTo(0.25, 2)
  })

  it('High-pass, Low-pass and De-click apply from the Effects menu', async () => {
    const clean = sine(440, 1, 0.3)
    const left = clean.slice()
    left[RATE / 2]! += 0.5
    await withSound(left)
    // Sensitivity, Longest click
    await applyEffect('effect.declick', [10, 2])
    let [out] = await saved()
    expect(Math.abs(out![RATE / 2]! - clean[RATE / 2]!)).toBeLessThan(0.02)
    // Cutoff, Slope: a 440 Hz tone two octaves under the cutoff goes through
    await applyEffect('effect.lowPass', [1760, 24])
    ;[out] = await saved()
    expect(peak(out!, RATE / 2)).toBeGreaterThan(0.25)
    // three octaves above the tone, 48 dB/octave: next to nothing is left
    await applyEffect('effect.highPass', [3520, 48])
    ;[out] = await saved()
    expect(peak(out!, RATE / 2)).toBeLessThan(0.01)
  })

  it('the channel effects, Change speed and Volume envelope apply from the Effects menu', async () => {
    const left = new Float32Array(2 * RATE).fill(0.6)
    await open(soundFile([left, new Float32Array(2 * RATE).fill(0.2)]))
    await applyEffect('effect.swapChannels')
    let [l, r] = await saved()
    expect(l![0]).toBeCloseTo(0.2, 3)
    expect(r![0]).toBeCloseTo(0.6, 3)
    // Balance: all the way right leaves the left silent
    await applyEffect('effect.balance', [100])
    ;[l] = await saved()
    expect(l![0]).toBeCloseTo(0, 3)
    click('quick.undo')
    await applyEffect('effect.toMono')
    ;[l, r] = await saved()
    expect(l![100]).toBeCloseTo(0.4, 3)
    expect(r![100]).toBeCloseTo(0.4, 3)
    // Start gain, End gain
    await applyEffect('effect.envelope', [0, -20])
    ;[l] = await saved()
    expect(l![2 * RATE - 1]!).toBeCloseTo(0.04, 2)
    // Speed: twice as fast is half as long
    await applyEffect('effect.changeSpeed', [200])
    ;[l] = await saved()
    expect(l!.length).toBe(RATE)
  })
})
