// SPDX-License-Identifier: Apache-2.0
// Trace image (docs/spec/svg-editor.md, Trace image): settings, presets, result types and
// SVG markup. The worker client is `@gladoffice/trace-wasm/client`.
export {
  DEFAULTS,
  PRESETS,
  QUALITY_EDGE,
  presetSettings,
  type Preset,
  type TraceSettings,
} from './settings'
export { countNodes } from './metrics'
export { hex, pathData, toSvg } from './svg'
export type { Request, Response } from './protocol'
export * from './types'
