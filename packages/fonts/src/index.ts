// SPDX-License-Identifier: Apache-2.0
/**
 * One font system for every editor (docs/spec/fonts.md): the GladOffice fonts (catalogue,
 * loader), the fonts on the user's device, and the font bytes PDF writers embed. The
 * shared picker is `@gladoffice/fonts/FontPicker.svelte`.
 */
export {
  FEATURED_FONTS,
  FONT_CATALOG,
  FONT_CATEGORIES,
  SCRIPT_FILTERS,
  fontInfo,
  isCjkScript,
  searchFonts,
  supportsCjk,
  type FontInfo,
  type ScriptFilter,
  type SearchFontsOptions,
} from './catalog'
export { CJK_STYLE_LABELS, cjkStyleOf, type CjkStyle } from './cjkStyles'
export { HOSTED, MATH_FAMILY, type HostedFace, type HostedFaces, type HostedFamily } from './hosted'
export { MATH_STACK, mathPictureCss, useMathFont } from './math'
export {
  declareFontFaces,
  ensureFont,
  ensurePreviewFont,
  facesForWeight,
  familyFaces,
  fontFaceRule,
  inRange,
  intersectRanges,
  previewable,
} from './loader'
export * from './device'
export {
  hostedSliceSubset,
  sfntBytes,
  type SfntFace,
  type SfntRefusal,
  type SfntResult,
  type SfntStyle,
} from './sfnt-bytes'
export { metricCompatible } from './metric-compatible'
export { widthFamily } from './width'
export { fallbackFamilies, fallbackRuns, fallbackText, fontStack } from './fallback'
export { scriptFaces } from './script-faces'
export { FONT_EMBED_STRINGS, type FontEmbedString } from './embed-strings'
export {
  FONT_PICKER_STRINGS,
  GROUP_LABELS,
  pickerRows,
  type FontGroup,
  type PickerInput,
  type PickerRow,
} from './picker'
