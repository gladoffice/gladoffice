// SPDX-License-Identifier: Apache-2.0
// Test helper: the built WebAssembly core (`bun run --filter @gladoffice/trace-wasm build`).
import { existsSync, readFileSync } from 'node:fs'
import { loadCore, type Core } from '../src/wasm'

const file = new URL('../generated/trace.wasm', import.meta.url)
let core: Promise<Core> | undefined

export function testCore(): Promise<Core> {
  if (!existsSync(file))
    throw new Error(
      'generated/trace.wasm is missing: run `bun run --filter @gladoffice/trace-wasm build`',
    )
  return (core ??= loadCore(readFileSync(file)))
}
