// SPDX-License-Identifier: Apache-2.0
// docs/spec/native-compute.md, Image encoding: the choice between the app's encoder and WASM
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NativeCaps } from '@gladoffice/platform/native-compute'

const bridge = vi.hoisted(() => ({
  caps: null as NativeCaps | null,
  invoke: vi.fn(),
  warn: vi.fn(),
}))

vi.mock('@gladoffice/platform/native-compute', () => ({
  nativeCaps: async () => bridge.caps,
  invokeNative: bridge.invoke,
  withNativeFallback: async <T>(native: () => Promise<T>, wasm: () => Promise<T>) => {
    try {
      return await native()
    } catch (error) {
      bridge.warn(error)
      return wasm()
    }
  },
}))

const { encodeAvif } = await import('../src/formats/avif-native')

const CAPS: NativeCaps = { version: 1, onnx: null, sheets: false, libreoffice: null }
const pixels = { width: 2, height: 1, data: new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255]) }
const NATIVE = new Uint8Array([1])
const WASM = new Uint8Array([2])

describe('AVIF encoding, native or WASM', () => {
  beforeEach(() => {
    bridge.caps = null
    bridge.invoke.mockReset()
    bridge.warn.mockReset()
  })

  it('the browser encodes with WASM and never asks the app', async () => {
    const wasm = vi.fn(async () => WASM)
    expect(await encodeAvif(pixels, 60, wasm)).toBe(WASM)
    expect(bridge.invoke).not.toHaveBeenCalled()
  })

  it('an app without a native AVIF encoder encodes with WASM', async () => {
    bridge.caps = CAPS
    expect(await encodeAvif(pixels, 60, async () => WASM)).toBe(WASM)
    bridge.caps = { ...CAPS, imageEncode: [] }
    expect(await encodeAvif(pixels, 60, async () => WASM)).toBe(WASM)
    expect(bridge.invoke).not.toHaveBeenCalled()
  })

  it('the desktop app encodes natively: the RGBA bytes raw, the settings as metadata', async () => {
    bridge.caps = { ...CAPS, imageEncode: ['avif'] }
    bridge.invoke.mockResolvedValue(NATIVE)
    const wasm = vi.fn(async () => WASM)
    expect(await encodeAvif(pixels, 60, wasm)).toBe(NATIVE)
    expect(wasm).not.toHaveBeenCalled()
    const [cmd, bytes, meta] = bridge.invoke.mock.calls[0]!
    expect(cmd).toBe('native_image_encode')
    expect(bytes).toBeInstanceOf(Uint8Array)
    expect([...bytes]).toEqual([...pixels.data])
    expect(meta).toEqual({ width: 2, height: 1, format: 'avif', quality: 60 })
  })

  it('a native failure falls back to WASM', async () => {
    bridge.caps = { ...CAPS, imageEncode: ['avif'] }
    bridge.invoke.mockRejectedValue(new Error('no such command'))
    expect(await encodeAvif(pixels, 60, async () => WASM)).toBe(WASM)
    expect(bridge.warn).toHaveBeenCalledOnce()
  })

  it('a picture past the native limits encodes with WASM without asking or warning', async () => {
    bridge.caps = { ...CAPS, imageEncode: ['avif'] }
    for (const [width, height] of [
      [16_385, 1],
      [1, 16_385],
      [8_193, 8_192],
    ]) {
      const big = { width, height, data: new Uint8ClampedArray(0) }
      expect(await encodeAvif(big, 60, async () => WASM)).toBe(WASM)
    }
    expect(bridge.invoke).not.toHaveBeenCalled()
    expect(bridge.warn).not.toHaveBeenCalled()
  })

  /** `smooth` of every 100 pixels are like their left neighbour, the others far from it */
  function mixed(width: number, height: number, smooth: number, alpha = 255) {
    const data = new Uint8ClampedArray(width * height * 4)
    for (let i = 0, v = 0; i < width * height; i++) {
      v = i % 100 < smooth ? v ^ 1 : (v + 90) % 250
      data.set([v, v, v, alpha], i * 4)
    }
    return { width, height, data }
  }

  it('a graphic or screenshot encodes with WASM, a photo natively', async () => {
    bridge.caps = { ...CAPS, imageEncode: ['avif'] }
    bridge.invoke.mockResolvedValue(NATIVE)
    expect(await encodeAvif(mixed(400, 600, 80), 60, async () => WASM)).toBe(WASM)
    expect(bridge.invoke).not.toHaveBeenCalled()
    expect(await encodeAvif(mixed(400, 600, 60), 60, async () => WASM)).toBe(NATIVE)
    expect(bridge.warn).not.toHaveBeenCalled()
  })

  it('a graphic encodes natively when the WASM encoder is missing or fails', async () => {
    bridge.caps = { ...CAPS, imageEncode: ['avif'] }
    const missing = async () => {
      throw new Error('avif_enc.wasm is missing')
    }
    bridge.invoke.mockResolvedValue(NATIVE)
    expect(await encodeAvif(mixed(400, 600, 80), 60, missing)).toBe(NATIVE)
    bridge.invoke.mockRejectedValue(new Error('no such command'))
    await expect(encodeAvif(mixed(400, 600, 80), 60, missing)).rejects.toThrow('is missing')
  })

  it('pixels nobody sees count as smooth, whatever their colour', async () => {
    bridge.caps = { ...CAPS, imageEncode: ['avif'] }
    expect(await encodeAvif(mixed(400, 600, 0, 0), 60, async () => WASM)).toBe(WASM)
    expect(bridge.invoke).not.toHaveBeenCalled()
  })

  it('a graphic over 2 megapixels encodes natively, as WASM would take too long', async () => {
    bridge.caps = { ...CAPS, imageEncode: ['avif'] }
    bridge.invoke.mockResolvedValue(NATIVE)
    const [width, height] = [2048, 1025]
    const flat = { width, height, data: new Uint8ClampedArray(width * height * 4) }
    expect(await encodeAvif(flat, 60, async () => WASM)).toBe(NATIVE)
  })
})
