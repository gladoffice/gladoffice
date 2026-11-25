// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import init, { XlsxEngine } from '../generated/gladoffice_xlsx_wasm.js'
import { serveEngine, type EngineScope } from './host'

serveEngine(self as unknown as EngineScope, async () => {
  // wasm-bindgen uses instantiateStreaming when MIME is application/wasm;
  // both download and compilation occur in this dedicated worker.
  await init({
    module_or_path: new URL('../generated/gladoffice_xlsx_wasm_bg.wasm', import.meta.url),
  })
  return new XlsxEngine()
})
