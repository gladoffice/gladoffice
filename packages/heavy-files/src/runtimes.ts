// SPDX-License-Identifier: Apache-2.0
// Apart from ort.ts because the build's config loads it in Node, where ort.ts's import of the
// platform's native bridge cannot resolve.

/** each backend's runtime: its script and the WebAssembly binary it loads */
export const RUNTIMES = {
  webgpu: { script: 'ort.webgpu.min.mjs', binary: 'ort-wasm-simd-threaded.asyncify.wasm' },
  wasm: { script: 'ort.wasm.min.mjs', binary: 'ort-wasm-simd-threaded.wasm' },
} as const

/** the script's WebAssembly glue, beside it in the folder */
export const glueOf = (binary: string) => binary.replace(/\.wasm$/, '.mjs')
