// SPDX-License-Identifier: Apache-2.0
// A track's ducking settings load with the first track that ducks, never at the editor's
// opening (docs/spec/audio.md, Budgets). In this order: once loaded, they stay.
import { describe, expect, it, vi } from 'vitest'
import { AudioDoc } from '@gladoffice/audio-core'
import { projectBytes } from '@gladoffice/audio-core/project'
import { controls, open, ramp, RATE, setup, ui } from './harness'

const load = vi.hoisted(() => ({ fail: true }))

vi.mock('../src/DuckingFields.svelte', async (importOriginal) => {
  if (load.fail) throw new Error('Failed to fetch dynamically imported module')
  return importOriginal()
})

setup()

const fields = () => ui.host.querySelectorAll('[data-command^="track.duckingSettings."]').length
const alert = () => ui.host.querySelector('[role="alert"]')

async function duckingProject() {
  const track = AudioDoc.newTrack('Voice', [{ source: [ramp(1)], offset: 0, length: RATE, at: 0 }])
  const doc = new AudioDoc(RATE, 1, [
    { ...track, ducking: { amount: 12, attack: 0.05, release: 0.3 } },
  ])
  return {
    id: 'ducks.gladaudio',
    name: 'ducks.gladaudio',
    bytes: await projectBytes(doc, { bits: 16 }),
    mimeType: 'application/vnd.gladoffice.audio+zip',
    lastModified: 1,
  }
}

describe('the ducking settings load on use', () => {
  it('a project with a track that ducks opens when they cannot load, and says why', async () => {
    await open(await duckingProject())
    expect(ui.host.querySelectorAll('.au-track')).toHaveLength(1)
    expect(controls('track.ducking')[0]!.getAttribute('aria-pressed')).toBe('true')
    await vi.waitFor(() => expect(alert()?.textContent).toBeTruthy())
  })

  it('a failed load leaves the track ducking; the next press of Ducking shows them', async () => {
    await open()
    const duck = () => controls('track.ducking')[0]!
    duck().click()
    await vi.waitFor(() => expect(alert()?.textContent).toBeTruthy())
    expect(duck().getAttribute('aria-pressed')).toBe('true')
    expect(fields()).toBe(0)
    load.fail = false
    duck().click()
    await vi.waitFor(() => expect(duck().getAttribute('aria-pressed')).toBe('false'))
    duck().click()
    await vi.waitFor(() => expect(fields()).toBe(3))
    expect(alert()).toBeNull()
  })

  it('a project with a track that ducks shows them with the editor', async () => {
    await open(await duckingProject())
    expect(fields()).toBe(3)
  })
})
