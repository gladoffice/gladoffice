// SPDX-License-Identifier: Apache-2.0
// The bitrate dialog and the label range export load on use, never at the editor's opening
// (docs/spec/audio.md, Budgets): a failed load says why and the next try works.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { unzipSync } from 'fflate'
import { writeWav } from '@gladoffice/audio-core'
import {
  button,
  click,
  open,
  pickNext,
  press,
  ramp,
  RATE,
  selectFrames,
  setup,
  soundFile,
  ui,
} from './harness'

const load = vi.hoisted(() => ({ fail: true }))

vi.mock('../src/label-export', async (importOriginal) => {
  if (load.fail) throw new Error('Failed to fetch dynamically imported module')
  return importOriginal()
})

/** a microphone the test only sees asked for */
function stubMicrophone() {
  vi.stubGlobal('navigator', {
    ...navigator,
    mediaDevices: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop() {} }] })) },
  })
}

setup()

describe("Audio's parts loaded on use", () => {
  it('the bitrate dialog and the label export are no static import of the editor', () => {
    const mount = readFileSync(resolve(__dirname, '../src/mount.svelte.ts'), 'utf8')
    expect(mount).not.toMatch(
      /^import [^'"]*['"](?:fflate|@gladoffice\/audio-core\/label-parts|\.\/BitrateDialog\.svelte|\.\/ask-bitrate|\.\/label-export)['"]/m,
    )
    // a save's own part, which its own module loads (docs/spec/shell.md, Idle preload)
    expect(mount).not.toMatch(/import\('\.\/ask-bitrate'\)/)
    const saving = readFileSync(resolve(__dirname, '../src/sound-info.ts'), 'utf8')
    expect(saving).toMatch(/import\('\.\/ask-bitrate'\)/)
    expect(mount).toMatch(/import\('\.\/label-export'\)/)
  })

  it('the decoder is no static import of the editor', () => {
    for (const file of ['mount.svelte.ts', 'controller.svelte.ts']) {
      const source = readFileSync(resolve(__dirname, '../src', file), 'utf8')
      expect(source).not.toMatch(/^import [^;]*['"]\.\/decode['"]/m)
      expect(source).toMatch(/import\('\.\/decode'\)/)
    }
  })

  it('a failed load of the label export says why and the next try exports', async () => {
    const ctx = await open(soundFile([ramp(2), ramp(2)]))
    press('Escape')
    selectFrames(0, 4000)
    click('toolbar.addLabel')
    await vi.waitFor(() => expect(ui.host.querySelector('.au-label-field')).not.toBeNull())
    ui.host
      .querySelector('.au-label-field')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    click('toolbar.exportLabels')
    await vi.waitFor(() =>
      expect(ui.host.querySelector('[role="alert"]')?.textContent).toBeTruthy(),
    )
    expect(ctx.exportFile).not.toHaveBeenCalled()
    expect(button('toolbar.exportLabels')!.disabled).toBe(false)
    load.fail = false
    vi.resetModules()
    click('toolbar.exportLabels')
    await vi.waitFor(() => expect(ctx.exportFile).toHaveBeenCalled())
    const zip = vi.mocked(ctx.exportFile).mock.calls[0]![0]
    expect(Object.keys(unzipSync(zip.bytes))).toEqual(['01 Label 1.wav'])
  })

  it('Record with a decoder that cannot load says why and asks for no microphone', async () => {
    stubMicrophone()
    await open()
    // a successful load stays in the mock registry: this one fails afresh
    vi.doMock('../src/decode', () => {
      throw new Error('Failed to fetch dynamically imported module')
    })
    try {
      click('toolbar.record')
      await vi.waitFor(() =>
        expect(ui.host.querySelector('[role="alert"]')?.textContent).toBeTruthy(),
      )
      // the load's own error, not the microphone's
      expect(ui.host.querySelector('[role="alert"]')!.textContent).not.toContain('microphone')
      expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled()
    } finally {
      vi.doUnmock('../src/decode')
      vi.resetModules()
    }
    click('toolbar.record')
    await vi.waitFor(() => expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled())
  })

  it('a Cancel while the decoder loads reads no file', async () => {
    await open(soundFile([ramp(1)]))
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    let asked = false
    vi.doMock('../src/decode', async (importOriginal) => {
      asked = true
      await gate
      return importOriginal()
    })
    vi.resetModules()
    try {
      const file = new File([writeWav([ramp(1)], RATE).slice()], 'more.wav', { type: 'audio/wav' })
      const read = vi.spyOn(file, 'arrayBuffer')
      pickNext(file)
      click('toolbar.importAudio')
      // the decoder is asked for and still loading
      await vi.waitFor(() => expect(asked).toBe(true))
      click('toolbar.cancelTask')
      release()
      // the editor's load settles with this one; then its next steps run
      await import('../src/decode')
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(read).not.toHaveBeenCalled()
      expect(ui.host.querySelectorAll('.au-track')).toHaveLength(1)
    } finally {
      release()
      vi.doUnmock('../src/decode')
    }
  })
})
