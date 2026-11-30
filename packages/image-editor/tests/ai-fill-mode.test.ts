// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The AI option of Content-aware fill and the Spot healing brush (docs/spec/image-editor.md,
// Tools › Content-aware fill, AI mode): off by default; on, the fill goes to the model.
import { fireEvent, render } from '@testing-library/svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fillMode } from '../src/fill-mode'
import { fillSelection } from '../src/patch'
import AiFillOption from '../src/tools/ai-fill/AiFillOption.svelte'

const byAi = vi.fn(async () => true)
vi.mock('../src/ai-fill', () => ({ fillByAi: (...args: unknown[]) => byAi(...(args as [])) }))
const app = vi.hoisted(() => ({ desktop: false }))
vi.mock('@gladoffice/heavy-files/in-app', () => ({ filesInApp: () => app.desktop }))

afterEach(() => {
  vi.unstubAllEnvs()
  fillMode.ai = false
  app.desktop = false
  byAi.mockClear()
})

const picture = () => ({ width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4) })
const mask = () => new Uint8Array(64).fill(1)

describe('AI fill option', () => {
  it('is off by default, and the checkbox turns it on and off', async () => {
    expect(fillMode.ai).toBe(false)
    const view = render(AiFillOption, { lang: 'en' })
    const box = view.container.querySelector<HTMLInputElement>('[data-pe-ai-fill]')!
    expect(box.checked).toBe(false)
    // "Smart": a model on this device, no AI provider, so no AI mark (docs/spec/ai.md, AI mark)
    expect(view.container.querySelector('label')!.textContent!.trim()).toBe('Smart')
    expect(view.container.querySelector('.gladoffice-ai-mark')).toBeNull()
    expect(view.container.querySelector('label')!.title).toMatch(/^Remove an object or blemish/)
    await fireEvent.click(box)
    expect(fillMode.ai).toBe(true)
    await fireEvent.click(box)
    expect(fillMode.ai).toBe(false)
  })

  it('its tooltip names the first-use download in a browser, none in the desktop app, which carries the model', () => {
    const web = render(AiFillOption, { lang: 'en' })
    expect(web.container.querySelector('label')!.title).toMatch(/downloads it \(about 14 MB\)/)
    web.unmount()
    app.desktop = true
    const desktop = render(AiFillOption, { lang: 'en' })
    expect(desktop.container.querySelector('label')!.title).toBe(
      'Remove an object or blemish with an AI model.',
    )
  })

  it('is absent from a build without the model (the inpaint pack)', () => {
    vi.stubEnv('GLADOFFICE_AI_FILL', 'off')
    const view = render(AiFillOption, { lang: 'en' })
    expect(view.container.querySelector('[data-pe-ai-fill]')).toBeNull()
  })

  it('off: the fill stays PatchMatch and the model never loads', async () => {
    const fill = vi.fn(async (p: { data: Uint8ClampedArray }) => p.data)
    expect(await fillSelection(picture(), mask(), fill)).toBe(true)
    expect(fill).toHaveBeenCalledOnce()
    expect(byAi).not.toHaveBeenCalled()
  })

  it('on: a fill without its own stand-in goes to the model, with progress and signal', async () => {
    fillMode.ai = true
    const progress = () => {}
    const signal = new AbortController().signal
    const p = picture()
    const m = mask()
    expect(await fillSelection(p, m, undefined, 24, progress, signal)).toBe(true)
    expect(byAi).toHaveBeenCalledWith(p, m, undefined, progress, signal)
  })

  it('on: an explicit fill (the agent, tests) is kept', async () => {
    fillMode.ai = true
    const fill = vi.fn(async (p: { data: Uint8ClampedArray }) => p.data)
    await fillSelection(picture(), mask(), fill)
    expect(fill).toHaveBeenCalledOnce()
    expect(byAi).not.toHaveBeenCalled()
  })
})
