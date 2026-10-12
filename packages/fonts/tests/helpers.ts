// SPDX-License-Identifier: Apache-2.0
/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { vi } from 'vitest'

// paths, not URL objects: under jsdom the global URL is not Node's
const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), '..')
const UI_FONTS = join(PACKAGE, '..', 'ui', 'src', 'fonts')

/** A font of the repository (Carlito, the metric-compatible Calibri). */
export const repoFont = (file: string) => new Uint8Array(readFileSync(join(UI_FONTS, file)))

/**
 * Serve our own origin from the working tree: the font files (`/hosted/...` under Vitest)
 * and the subsetter's wasm. Returns the requested URLs.
 */
export function serveOwnOrigin(): string[] {
  const requested: string[] = []
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = String(input)
    requested.push(url)
    // file: URLs, the dev server's /@fs/ paths, and paths from the package root
    const served = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]
    const path = url.startsWith('file:')
      ? fileURLToPath(url)
      : served.startsWith('/@fs/')
        ? served.slice('/@fs'.length)
        : join(PACKAGE, served)
    try {
      const bytes = readFileSync(path)
      return {
        ok: true,
        arrayBuffer: async () =>
          bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
        json: async () => JSON.parse(bytes.toString('utf8')),
      }
    } catch {
      return { ok: false }
    }
  })
  return requested
}

/** A font collection (`.ttc`) holding these single fonts, each face pointing at its own tables. */
export function collection(fonts: Uint8Array[]): Uint8Array {
  const bases: number[] = []
  let size = 12 + 4 * fonts.length
  for (const font of fonts) {
    size = (size + 3) & ~3
    bases.push(size)
    size += font.length
  }
  const out = new Uint8Array(size)
  const v = new DataView(out.buffer)
  out.set([0x74, 0x74, 0x63, 0x66]) // 'ttcf'
  v.setUint32(4, 0x00010000)
  v.setUint32(8, fonts.length)
  fonts.forEach((font, i) => {
    const base = bases[i]
    v.setUint32(12 + 4 * i, base)
    out.set(font, base)
    // the copied directory's offsets become offsets from the start of the collection
    for (let t = 0; t < v.getUint16(base + 4); t++) {
      const offset = base + 12 + 16 * t + 8
      v.setUint32(offset, v.getUint32(offset) + base)
    }
  })
  return out
}

/** The tables of a single font, by tag. */
export function tables(bytes: Uint8Array): Map<string, { at: number; length: number }> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const out = new Map<string, { at: number; length: number }>()
  for (let t = 0; t < v.getUint16(4); t++) {
    const entry = 12 + 16 * t
    const tag = String.fromCharCode(...bytes.subarray(entry, entry + 4))
    out.set(tag, { at: v.getUint32(entry + 8), length: v.getUint32(entry + 12) })
  }
  return out
}

/** A copy of a single font with its OS/2 `fsType` set. */
export function withFsType(font: Uint8Array, fsType: number): Uint8Array {
  const out = font.slice()
  new DataView(out.buffer).setUint16(tables(out).get('OS/2')!.at + 8, fsType)
  return out
}

/** OS/2 usWeightClass of a single font. */
export function weightClass(bytes: Uint8Array): number {
  return new DataView(bytes.buffer, bytes.byteOffset).getUint16(tables(bytes).get('OS/2')!.at + 4)
}

/** A FontData-shaped face whose `blob()` reads `bytes`. */
export function fontData(family: string, style: string, postscriptName: string, bytes: Uint8Array) {
  return {
    family,
    style,
    postscriptName,
    fullName: `${family} ${style}`,
    blob: async () => ({ arrayBuffer: async () => bytes.slice().buffer }),
  }
}

/** Local Font Access: `queryLocalFonts` answering with `faces`, and the permission's state. */
export function localFontAccess(faces: unknown[], state: PermissionState = 'granted') {
  const query = vi.fn(async () => faces)
  Object.defineProperty(window, 'queryLocalFonts', { value: query, configurable: true })
  Object.defineProperty(navigator, 'permissions', {
    value: { query: async () => ({ state }) },
    configurable: true,
  })
  return query
}
