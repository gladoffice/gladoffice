// SPDX-License-Identifier: Apache-2.0
// The CLI's addon loader and its fallback (docs/spec/native-compute.md, The command line).
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  invokeNative,
  nativeCaps,
  setNativeHost,
  type NativeCaps,
} from '@gladoffice/platform/native-compute'
import { installNativeHost, loadNativeAddon, platformAddon } from '../src/native-addon'

const CAPS: NativeCaps = {
  version: 1,
  onnx: null,
  sheets: false,
  libreoffice: null,
  ocr: null,
  imageEncode: ['avif'],
  trace: true,
  mp3: true,
}

function fakeAddon(version = '1.2.3', caps: unknown = CAPS) {
  return {
    version: () => version,
    caps: () => caps,
    native_mp3_encode: vi.fn(async (meta: unknown, bytes: Uint8Array) =>
      Uint8Array.of(bytes.length, (meta as { kbps: number }).kbps),
    ),
  }
}

const requiring = (addon: unknown) => vi.fn((_path: string) => addon)
const failing = () =>
  vi.fn((_path: string): unknown => {
    throw new Error('Cannot find module')
  })
const named = (name: string) => name

afterEach(() => setNativeHost(null))

describe('the CLI addon', () => {
  it('without an addon every routed operation uses WASM', async () => {
    installNativeHost('1.2.3', () => loadNativeAddon('1.2.3', {}, failing(), named))
    expect(await nativeCaps()).toBeNull()
    await expect(invokeNative('native_mp3_encode', new Uint8Array(4), {})).rejects.toThrow()
  })

  it('GLADOFFICE_WASM_ONLY keeps a working addon unused', () => {
    const require = requiring(fakeAddon())
    expect(loadNativeAddon('1.2.3', { GLADOFFICE_WASM_ONLY: '1' }, require, named)).toBeNull()
    expect(require).not.toHaveBeenCalled()
  })

  it('an addon that fails to load is ignored silently', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gladoffice-addon-'))
    try {
      const broken = join(dir, 'gladoffice.node')
      writeFileSync(broken, 'not a shared library')
      const warn = vi.spyOn(console, 'warn')
      const error = vi.spyOn(console, 'error')
      expect(loadNativeAddon('1.2.3', { GLADOFFICE_NATIVE_ADDON: broken })).toBeNull()
      expect(
        loadNativeAddon('1.2.3', { GLADOFFICE_NATIVE_ADDON: join(dir, 'none.node') }),
      ).toBeNull()
      expect(loadNativeAddon('1.2.3', {}, requiring({ caps: () => CAPS }), named)).toBeNull()
      expect(warn).not.toHaveBeenCalled()
      expect(error).not.toHaveBeenCalled()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('an addon of another version is ignored', () => {
    const load = (version: string, addon: unknown) =>
      loadNativeAddon(version, {}, requiring(addon), named)
    expect(load('1.2.3', fakeAddon('1.2.2'))).toBeNull()
    expect(load('1.2.3', fakeAddon('1.2.3', { version: 2 }))).toBeNull()
    // a checkout's CLI says 1.2.3-dev; its own cargo build says 1.2.3
    expect(load('1.2.3-dev', fakeAddon('1.2.3'))).not.toBeNull()
  })

  it("the addon's caps become nativeCaps and its commands invokeNative", async () => {
    const addon = fakeAddon()
    const require = requiring(addon)
    installNativeHost('1.2.3', () => loadNativeAddon('1.2.3', {}, require, named))
    expect(require).not.toHaveBeenCalled()
    expect(await nativeCaps()).toEqual(CAPS)
    expect(await invokeNative('native_mp3_encode', new Uint8Array(8), { kbps: 128 })).toEqual(
      Uint8Array.of(8, 128),
    )
    await expect(invokeNative('version', new Uint8Array(0))).rejects.toThrow(/no version/)
    expect(require).toHaveBeenCalledTimes(1)
    expect(require).toHaveBeenCalledWith(platformAddon())
  })

  it.skipIf(!process.env.GLADOFFICE_NATIVE_ADDON)('a built addon loads with its caps', async () => {
    const { version } = (await import('../package.json')).default
    const addon = loadNativeAddon(version)
    expect(addon?.caps()).toMatchObject({
      version: 1,
      imageEncode: ['avif'],
      trace: true,
      mp3: true,
    })
  })
})
