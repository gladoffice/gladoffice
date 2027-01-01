// SPDX-License-Identifier: Apache-2.0
// The label strip, its commands and what a save keeps of the labels (docs/spec/audio.md,
// More effects › Labels).
import { describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { unzipSync } from 'fflate'
import { encodeFlacFile } from '@gladoffice/audio-core/flac'
import { writeSoundInfo } from '@gladoffice/audio-core/sound-write'
import { readWav } from '@gladoffice/audio-core'
import { readWavLabels, withWavLabels } from '@gladoffice/audio-core/wav-labels'
import { withTags } from '@gladoffice/audio-core/tags'
import { readSoundTags, soundInfo } from '@gladoffice/audio-core/tags-file'
import {
  RATE,
  button,
  click,
  open,
  press,
  ramp,
  selectFrames,
  setup,
  soundFile,
  stubDecoder,
  ui,
} from './harness'

setup()

/** the strip loads on the first label: wait for it */
const strip = async () => {
  await vi.waitFor(() => expect(ui.host.querySelector('.au-labels')).not.toBeNull())
  flushSync()
}
const labelButtons = () => [...ui.host.querySelectorAll<HTMLButtonElement>('.au-label')]

function key(target: Element, k: string) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
  flushSync()
}

describe('audio labels', () => {
  it.each(['wav', 'flac'])(
    'leaving a label and volume untouched preserves the tagged %s',
    async (format) => {
      const file = soundFile([ramp(1)])
      const meta = { title: 'Interview', album: 'Talks' }
      const labels = [{ id: 'l1', at: 123, end: 901, text: 'Intro\nTake 2' }]
      const bytes =
        format === 'wav'
          ? withWavLabels(withTags(file.bytes, meta), labels)
          : writeSoundInfo(encodeFlacFile([ramp(1)], RATE), meta, {
              toSource: false,
              marked: { labels, sampleRate: RATE, length: RATE },
            }).bytes
      if (format === 'flac') stubDecoder([ramp(1)])
      await open({ ...file, name: 'voice.' + format, mimeType: 'audio/' + format, bytes })
      await strip()
      key(labelButtons()[0]!, 'Enter')
      for (const selector of ['.au-label-field', '[data-command="track.volume"]']) {
        const field = ui.host.querySelector<HTMLInputElement>(selector)!
        field.focus()
        key(field, 'Enter')
        field.blur()
        expect(button('quick.undo')!.disabled).toBe(true)
        expect((await ui.handle!.save()).bytes).toEqual(bytes)
      }
    },
  )

  it('retyping the displayed label removes the hidden line break', async () => {
    const file = soundFile([ramp(1)])
    const bytes = withWavLabels(file.bytes, [{ id: 'l1', at: 123, end: 901, text: 'Take\n2' }])
    await open({ ...file, bytes })
    await strip()
    key(labelButtons()[0]!, 'Enter')
    const field = ui.host.querySelector<HTMLInputElement>('.au-label-field')!
    expect(field.value).toBe('Take2')
    field.dispatchEvent(new Event('input', { bubbles: true }))
    key(field, 'Enter')
    expect(labelButtons()[0]!.textContent).toBe('Take2')
  })

  it('Add label names the selection and Enter keeps the text typed; a click selects its range', async () => {
    await open(soundFile([ramp(2), ramp(2)]))
    expect(ui.host.querySelector('.au-labels')).toBeNull()
    selectFrames(1000, 3000)
    click('toolbar.addLabel')
    await strip()
    const field = ui.host.querySelector<HTMLInputElement>('.au-label-field')!
    expect(field.value).toBe('Label 1')
    field.value = 'Intro'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    // an input method's own Escape neither ends the rename nor drops the text
    field.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true }),
    )
    flushSync()
    expect(ui.host.querySelector('.au-label-field')).toBe(field)
    key(field, 'Enter')
    const [label] = labelButtons()
    expect(label!.textContent).toBe('Intro')
    // undo takes the label's name back, then the label
    click('quick.undo')
    expect(labelButtons()[0]!.textContent).toBe('Label 1')
    click('quick.redo')
    // a click on the label selects its range
    press('Home')
    labelButtons()[0]!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
    labelButtons()[0]!.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }))
    flushSync()
    expect(ui.host.querySelector('[aria-label="Playback"]')!.textContent).toContain(
      'Selection 0:00.125 – 0:00.375',
    )
    // Ctrl+B adds a point at the cursor; Delete on a focused label removes it
    press('Home')
    press('b', { ctrlKey: true, metaKey: true })
    await vi.waitFor(() => expect(ui.host.querySelector('.au-label-field')).not.toBeNull())
    key(ui.host.querySelector('.au-label-field')!, 'Escape')
    expect(labelButtons()).toHaveLength(2)
    key(labelButtons()[0]!, 'Delete')
    expect(labelButtons().map((b) => b.textContent)).toEqual(['Intro'])
  })

  it('Add label with the cursor past the end of the sound puts the label at the end', async () => {
    await open(soundFile([ramp(1)]))
    selectFrames(RATE * 2, RATE * 2)
    press('b', { ctrlKey: true, metaKey: true })
    await strip()
    expect(ui.host.querySelector('[role="alert"]')).toBeNull()
    key(ui.host.querySelector('.au-label-field')!, 'Enter')
    expect(readWavLabels((await ui.handle!.save()).bytes)).toMatchObject([{ at: RATE, end: RATE }])
  })

  it('Delete on a label keeps the keys: the focus goes to the next label, after the last to the editor', async () => {
    await open(soundFile([ramp(2), ramp(2)]))
    for (const at of [1000, 3000]) {
      selectFrames(at, at + 500)
      click('toolbar.addLabel')
      await strip()
      key(ui.host.querySelector('.au-label-field')!, 'Enter')
    }
    const [first, second] = labelButtons()
    first!.focus()
    key(first!, 'Delete')
    await vi.waitFor(() => expect(document.activeElement).toBe(second))
    key(second!, 'Delete')
    expect(labelButtons()).toHaveLength(0)
    expect(document.activeElement).toBe(ui.host.querySelector('.au-editor'))
  })

  it('dragging a label moves it as one undo step; a double-click renames it', async () => {
    await open(soundFile([ramp(2), ramp(2)]))
    selectFrames(1000, 3000)
    click('toolbar.addLabel')
    await strip()
    key(ui.host.querySelector('.au-label-field')!, 'Enter')
    const label = () => labelButtons()[0]!
    const left = () => parseFloat(label().style.left)
    const before = left()
    const pointer = (type: string, clientX: number) =>
      label().dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX }))
    pointer('pointerdown', 100)
    pointer('pointermove', 140)
    pointer('pointerup', 140)
    flushSync()
    expect(left()).toBeCloseTo(before + 40, 0)
    click('quick.undo')
    expect(left()).toBeCloseTo(before, 5)
    click('quick.redo')
    expect(left()).toBeCloseTo(before + 40, 0)

    label().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    flushSync()
    const field = ui.host.querySelector<HTMLInputElement>('.au-label-field')!
    expect(field.value).toBe('Label 1')
    field.value = 'Verse'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    key(field, 'Enter')
    expect(labelButtons().map((b) => b.textContent)).toEqual(['Verse'])
    // the rename keeps the moved place
    expect(left()).toBeCloseTo(before + 40, 0)
  })

  it('a WAV opens with its labels and saves them back, a FLAC keeps them as chapters', async () => {
    const labels = [
      { id: 'l1', at: 0, end: 4000, text: 'Intro' },
      { id: 'l2', at: 8000, end: 8000, text: 'Cue' },
    ]
    const file = soundFile([ramp(2), ramp(2)])
    await open({ ...file, bytes: withWavLabels(file.bytes, labels) })
    await strip()
    expect(labelButtons().map((b) => b.textContent)).toEqual(['Intro', 'Cue'])
    const saved = await ui.handle!.save({ format: 'wav24' })
    expect(readWavLabels(saved.bytes)).toEqual(labels)
    const flac = await ui.handle!.save({ format: 'flac' })
    expect(flac.notices).toBeUndefined()
    expect(soundInfo(flac.bytes).chapters).toEqual([
      { at: 0, end: 0.5, text: 'Intro' },
      { at: 1, end: 1, text: 'Cue' },
    ])
  })

  it('a cut moves the labels, and one that goes with its sound is named until Undo brings it back', async () => {
    const labels = [
      { id: 'l1', at: 2000, end: 2000, text: 'Gone' },
      { id: 'l2', at: 8000, end: 8000, text: 'Cue' },
    ]
    const file = soundFile([ramp(2), ramp(2)])
    await open({ ...file, bytes: withWavLabels(file.bytes, labels) })
    await strip()
    selectFrames(1000, 4000)
    click('toolbar.cut')
    expect(labelButtons().map((b) => b.textContent)).toEqual(['Cue'])
    expect(ui.host.textContent).toContain('1 label went with the sound: Gone. Undo restores them.')
    const saved = await ui.handle!.save({ format: 'wav24' })
    expect(readWavLabels(saved.bytes)).toEqual([{ id: 'l1', at: 5000, end: 5000, text: 'Cue' }])
    click('quick.undo')
    expect(labelButtons().map((b) => b.textContent)).toEqual(['Gone', 'Cue'])
  })

  it('Export label ranges writes a ZIP of one WAV per range label', async () => {
    const ctx = await open(soundFile([ramp(2), ramp(2)]))
    expect(button('toolbar.exportLabels')!.disabled).toBe(true)
    press('Escape')
    selectFrames(0, 4000)
    click('toolbar.addLabel')
    await strip()
    key(ui.host.querySelector('.au-label-field')!, 'Enter')
    selectFrames(8000, 12000)
    click('toolbar.addLabel')
    await vi.waitFor(() => expect(ui.host.querySelector('.au-label-field')).not.toBeNull())
    const field = ui.host.querySelector<HTMLInputElement>('.au-label-field')!
    field.value = 'Out/ro'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    key(field, 'Enter')
    click('toolbar.exportLabels')
    await vi.waitFor(() => expect(ctx.exportFile).toHaveBeenCalled())
    const zip = vi.mocked(ctx.exportFile).mock.calls[0]![0]
    expect(zip.name).toBe('voice labels.zip')
    const files = unzipSync(zip.bytes)
    expect(Object.keys(files)).toEqual(['01 Label 1.wav', '02 Out ro.wav'])
    expect(readWav(files['02 Out ro.wav']!).channels[0]!.length).toBe(4000)
    await vi.waitFor(() => expect(ui.host.textContent).toContain('2 label ranges exported.'))
    // a ZIP that cannot be written says why
    vi.mocked(ctx.exportFile).mockRejectedValueOnce(new Error('The disk is full'))
    click('toolbar.exportLabels')
    await vi.waitFor(() => expect(ui.host.textContent).toContain('The disk is full'))
    void RATE
  })

  it("the agent's export offers labels once a range label exists and writes the same ZIP", async () => {
    await open(soundFile([ramp(2), ramp(2)]))
    const handle = ui.handle!
    const ids = () => handle.exportFormats!().map((format) => format.id)
    expect(ids()).not.toContain('labels')
    selectFrames(0, 4000)
    click('toolbar.addLabel')
    await strip()
    key(ui.host.querySelector('.au-label-field')!, 'Enter')
    expect(handle.exportFormats!().find((format) => format.id === 'labels')).toMatchObject({
      extensions: ['zip'],
      mimeType: 'application/zip',
    })
    const zip = await handle.exportAs!('labels')
    expect(zip.name).toBe('voice labels.zip')
    const files = unzipSync(zip.bytes)
    expect(Object.keys(files)).toEqual(['01 Label 1.wav'])
    expect(readWav(files['01 Label 1.wav']!).channels[0]!.length).toBe(4000)
  })

  it('a label range carries the chunks of the WAV it is from but its loops, which the export names', async () => {
    const file = soundFile([ramp(2), ramp(2)])
    const chunk = (id: string) => [...new TextEncoder().encode(id), 2, 0, 0, 0, 1, 2]
    const bytes = new Uint8Array([...file.bytes, ...chunk('smpl'), ...chunk('acid')])
    new DataView(bytes.buffer).setUint32(4, bytes.length - 8, true)
    await open({ ...file, bytes })
    selectFrames(0, 4000)
    click('toolbar.addLabel')
    await strip()
    key(ui.host.querySelector('.au-label-field')!, 'Enter')
    const zip = await ui.handle!.exportAs!('labels')
    expect(zip.infoDropped).toEqual(['smpl', 'new places for its acid chunks'])
    const part = unzipSync(zip.bytes)['01 Label 1.wav']!
    const text = new TextDecoder('latin1').decode(part)
    expect([text.includes('acid'), text.includes('smpl')]).toEqual([true, false])
  })

  it('a sound file opens with its own tags, and each exported label range carries them', async () => {
    const file = soundFile([ramp(2), ramp(2)])
    const tagged = withTags(file.bytes, { title: 'Talk', license: 'CC0-1.0', album: 'Talks' })
    const ctx = await open({ ...file, bytes: tagged })
    // a save of the tab keeps them
    expect(readSoundTags((await ui.handle!.save({ format: 'wav' })).bytes).meta).toEqual({
      title: 'Talk',
      license: 'CC0-1.0',
      album: 'Talks',
    })
    selectFrames(0, 4000)
    click('toolbar.addLabel')
    await strip()
    key(ui.host.querySelector('.au-label-field')!, 'Enter')
    click('toolbar.exportLabels')
    await vi.waitFor(() => expect(ctx.exportFile).toHaveBeenCalled())
    const files = unzipSync(vi.mocked(ctx.exportFile).mock.calls[0]![0].bytes)
    expect(readSoundTags(files['01 Label 1.wav']!).meta).toEqual({
      title: 'Talk',
      license: 'CC0-1.0',
      album: 'Talks',
    })
  })
})
