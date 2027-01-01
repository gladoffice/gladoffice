// SPDX-License-Identifier: Apache-2.0
// Trace image (docs/spec/svg-editor.md, Trace image): settings, presets, result types and
// SVG markup. The worker client is `@gladoffice/trace-wasm/client`.
export {
  DEFAULTS,
  presetSettings,
  QUALITY_EDGE,
  requestQuality,
  requestSettings,
  TRACE_PRESETS,
  type TracePreset,
  type TraceRequest,
  type TraceSettings,
} from './settings'
export { countNodes } from './metrics'
export { hex, toSvg } from './svg'
export { keptText, withTexts, type KeptText } from './texts'
export * from './types'
