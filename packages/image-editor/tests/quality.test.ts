// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Quality on Save As JPEG, WebP and AVIF (docs/spec/image-editor.md, Full picture editor →
// Formats): the slider and the file size it makes, with the real AVIF encoder.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render, waitFor } from '@testing-library/svelte'
import { afterEach, describe, expect, it } from 'vitest'
import { QUALITY_START } from '../src/codec'
import { avifBytes } from '../src/formats/avif-encode'
import Quality from '../src/formats/Quality.svelte'
import { en } from '../src/i18n'
import { blank } from '../src/pixels'
import type { ToolContext } from '../src/tools/context'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('quality', () => {
  it('the quality slider changes the encoded size', async () => {
    expect(QUALITY_START).toEqual({ 'image/jpeg': 90, 'image/webp': 90, 'image/avif': 60 })
    // a noisy picture, so the quality matters
    const p = blank(48, 32)
    let seed = 7
    for (let i = 0; i < p.data.length; i++) p.data[i] = i % 4 === 3 ? 255 : (seed = (seed * 1103515245 + 12345) & 0x7fffffff) & 255
    const wasm = new Uint8Array(
      readFileSync(resolve(__dirname, '../../../node_modules/@jsquash/avif/codec/enc/avif_enc.wasm')),
    )
    const measure = async (q: number) => (await avifBytes(p, q, wasm)).length
    const measureOptions = (o: { quality?: number }) => measure(o.quality!)
    const ctx = {
      t: (key: keyof typeof en, params?: Record<string, string>) =>
        en[key].replace(/\{(\w+)\}/g, (_, k: string) => params?.[k] ?? ''),
    } as unknown as ToolContext
    const chosen: ({ quality?: number } | null)[] = []
    const { container } = render(Quality, {
      props: {
        ctx,
        close: () => {},
        type: 'image/avif',
        start: { quality: QUALITY_START['image/avif']! },
        measure: measureOptions,
        done: (o: { quality?: number } | null) => chosen.push(o),
      },
    })
    const $ = (s: string) => container.querySelector<HTMLElement>(s)!
    const sizeAt = async () => {
      await waitFor(() => expect($('[data-pe-quality-size]').textContent).toMatch(/^File size: /), { timeout: 10_000 })
      return $('[data-pe-quality-size]').textContent
    }
    expect($('[data-pe-quality-slider]').getAttribute('min')).toBe('1')
    expect($('[data-pe-quality-slider]').getAttribute('max')).toBe('100')
    expect(($('[data-pe-quality-slider]') as HTMLInputElement).value).toBe('60')
    const kb = (text: string) => Number(/([\d.]+)/.exec(text)![1])
    const at60 = await sizeAt()
    expect(kb(at60)).toBeCloseTo((await measure(60)) / 1024, 1)

    await fireEvent.input($('[data-pe-quality-slider]'), { target: { value: '100' } })
    await waitFor(() => expect($('[data-pe-quality-size]').textContent).not.toBe(at60), { timeout: 10_000 })
    const at100 = await sizeAt()
    expect(kb(at100)).toBeGreaterThan(kb(at60))
    expect(await measure(100)).toBeGreaterThan(await measure(60))
    expect(await measure(10)).toBeLessThan(await measure(60))

    await fireEvent.click($('[data-pe-quality-ok]'))
    expect(chosen).toEqual([{ quality: 100 }])
  })
})
