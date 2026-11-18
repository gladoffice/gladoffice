// SPDX-License-Identifier: Apache-2.0
// Insert speech… (docs/spec/tts.md, 8): the speech dialog, then the speech in at the cursor
// as one undo step, resampled to the document's rate.
import { describe, expect, it, vi } from 'vitest'
import { RATE, click, open, press, ramp, saved, setup, soundFile } from './harness'

const dialog = vi.hoisted(() => ({ openSpeechDialog: vi.fn() }))
vi.mock('@gladoffice/tts-ui', () => dialog)

setup()

/** half a second at 24 kHz, a constant 0.25: a quarter at the document's 8 kHz */
const speech = () => ({
  speech: {
    audio: new Float32Array(12000).fill(0.25),
    sampleRate: 24000,
    duration: 0.5,
    words: [{ t0: 0, t1: 0.4, text: 'Hello' }],
  },
  text: 'Hello.',
  voice: 'af_maple',
  speed: 1,
  speechLang: 'en' as const,
})

describe('Insert speech', () => {
  it('insert speech puts the speech in at the cursor as one undo step', async () => {
    const left = ramp(1)
    await open(soundFile([left, left.slice()]))
    dialog.openSpeechDialog.mockResolvedValue(speech())
    press('End')
    click('insert.speech')
    await vi.waitFor(async () => expect((await saved())[0]!.length).toBe(RATE + RATE / 2))
    expect(dialog.openSpeechDialog).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'insert', lang: 'en' }),
    )
    const [out, right] = await saved()
    expect(out![RATE + 100]).toBeCloseTo(0.25, 3)
    expect(right![RATE + 100]).toBeCloseTo(0.25, 3)
    expect(out![100]).toBeCloseTo(left[100]!, 3)
    click('quick.undo')
    expect((await saved())[0]!.length).toBe(RATE)
  })

  it("insert speech resamples to the document's rate", async () => {
    await open(soundFile([ramp(1)]))
    dialog.openSpeechDialog.mockResolvedValue(speech())
    click('insert.speech')
    // 12000 samples at 24 kHz are 4000 frames at 8 kHz, inserted at the start
    await vi.waitFor(async () => expect((await saved())[0]!.length).toBe(RATE + 4000))
    expect((await saved())[0]![2000]).toBeCloseTo(0.25, 3)
  })

  it('cancelling the dialog changes nothing', async () => {
    await open(soundFile([ramp(1)]))
    dialog.openSpeechDialog.mockResolvedValue(null)
    click('insert.speech')
    await vi.waitFor(() => expect(dialog.openSpeechDialog).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 0))
    expect((await saved())[0]!.length).toBe(RATE)
  })

  it('insert speech loads the dialog on use only', async () => {
    // no static import of the dialog or the speech client: they stay out of the first open
    const sources = [
      (await import('../src/controller.svelte.ts?raw')).default,
      (await import('../src/AudioEditor.svelte?raw')).default,
    ]
    for (const source of sources)
      expect(source).not.toMatch(/^\s*import (?!type)[^\n]*@gladoffice\/tts/m)
    expect(sources[0]).toContain("import('@gladoffice/tts-ui')")
  })
})
