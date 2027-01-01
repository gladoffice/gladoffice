// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { resvgWasmPath } from '../resources'

let wasm: Promise<typeof import('@resvg/resvg-wasm')> | undefined
/** resvg, which draws an SVG without a browser; its WebAssembly can be started only once a process */
export const resvg = () =>
  (wasm ??= import('@resvg/resvg-wasm').then(async (m) => {
    await m.initWasm(readFileSync(resvgWasmPath()))
    return m
  }))
