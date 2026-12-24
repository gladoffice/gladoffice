// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
export * from './types'
export {
  deobfuscateOdttf,
  isSfnt,
  parseFontTable,
  readEmbeddedFonts,
  sfntLineMetrics,
} from './font-table'
export { decodeEntities } from './parse-xml-text'
export { sdtCheckboxGlyphs, sdtCheckboxIsChecked } from './checkbox-control'
export {
  drawingRunImage,
  hfDrawingImage,
  isAnchorRun,
  parseDocx,
  reconcileGridColumns,
  styleRunFormat,
  type DocumentPass,
  type ParseExtras,
  type ParseOptions,
} from './parse'
export {
  assertZipInflatesWithinLimits,
  assertZipWithinLimits,
  DOCX_ZIP_LIMITS,
  readDocxPartBase64,
} from './zip-load'
export { LINKED_PICTURE_PLACEHOLDER } from './linked-picture'
export { LAZY_MEDIA_SCHEME, isLazyMediaPart, lazyMediaUrl, parseLazyMediaUrl } from './lazy-media'
export { setAltChunkHtmlConverter, type AltChunkHtmlConverter } from './alt-chunk'
export { tocLevelOf } from './parse-fields'
export {
  saveDocx,
  findChartWorkbookPath,
  type SaveBlock,
  type SaveOptions,
  type StyleUpsert,
  type ParsedDocFull,
} from './patch'
export {
  TABLE_HEADER_FILL,
  applyImageWrap,
  applyImageZOrder,
  applyShapeWrapAt,
  applyShapeZOrderAt,
  type ShapeDrawingLocation,
  buildAnchoredTextboxParagraphXml,
  buildShapeParagraphXml,
  buildTextboxParagraphXml,
  buildWordArtParagraphXml,
  type AnchoredTextboxOptions,
  type TextboxContentParagraph,
  generateCaptionXml,
  generateIndexFieldXml,
  generateParagraphXml,
  generateTableModelXml,
  generateTableXml,
  generateTocFieldXml,
  mergePPrFormat,
  setPPrChange,
  stripPPrChange,
  firstElement,
  patchFieldParagraphXml,
  onPicture,
  patchImageParagraphXml,
  patchMathTokens,
  patchTableCellTexts,
  raiseRevisionIds,
  patchTextboxHeights,
  patchTextboxParas,
  patchTextboxSizes,
  patchShapeStyles,
  type ShapeStylePatch,
  patchDrawingExtent,
  buildLineParagraphXml,
  LINE_KINDS,
  type TextboxSizePatch,
  type CellParaPatch,
  type CellTextsPatch,
  type FieldTextPatch,
  type GenerateContext,
  type ImagePatch,
  type TextboxParaPatch,
  type TextboxParasPatchSet,
  type TableGenOptions,
  type TocEntry,
} from './generate'
export {
  buildChartPartXml,
  buildChartWorkbookXlsxBase64,
  patchChartWorkbookXlsxBase64,
  parseChartPartXml,
  patchChartPartXml,
  lumHex,
  colLetter,
  CHART_WORKBOOK_REL_TYPE,
  type ChartPatch,
  type ChartSeriesPatch,
} from './chart'
export {
  displayMathAlign,
  mathParagraphXml,
  mathTokensOf,
  ommlFragmentsOf,
  ommlToMathML,
} from './math'
export {
  paragraphRevisionXml,
  readParagraphRevision,
  setMarkRevisions,
  unwrapBlockRevision,
} from './block-revision-xml'
export { scanBody, type BodyElement, type BodyScan } from './scan'
export {
  BLANK_BULLET_NUM_ID,
  BLANK_ORDERED_NUM_ID,
  buildBlankDocx,
  customLevelFromNumberingLevel,
  customLevelXml,
  mergeLevelXml,
  numberingLevelFromCustom,
  paperSizeForLocale,
  paperSizeForRegion,
  type BlankDocxOptions,
  type BlankPaperSize,
  type CustomNumberingLevel,
} from './blank'
export {
  DEFAULT_SECTION,
  applySectionSettings,
  applyPageNumType,
  applySectionStartType,
  applyTitlePg,
  sectionFromSectPr,
  readPageColor,
  readSections,
  readSectionSettings,
  sectionSettingsFromXml,
  notePropsFromXml,
  xmlFlagOn,
} from './section'
export { nextNoteId, parseNotesXml, type NoteKind } from './notes'
export {
  isPictureWatermark,
  pictureWatermarkPreviewImage,
  readPictureWatermark,
  readWatermarkText,
  type PictureWatermarkInfo,
  type PictureWatermarkSpec,
  type Watermark,
  type WatermarkSpec,
} from './watermark'
export {
  mergeStyleXml,
  mergeDefaultFontsXml,
  type DefaultFonts,
  pendingHeadingLevel,
  type StyleHeadingInfo,
  type StyleParaProps,
  type StyleRunProps,
} from './style-upsert'
export {
  INK_NAME_PREFIX,
  anchoredInkRunXml,
  findInkRuns,
  injectInkRunsIntoParagraph,
  stripInkRuns,
} from './ink'
export { bibliographyLine, citationText, parseSourcesXml } from './sources'
export { parseZoteroDocumentDataXml, patchZoteroDocumentDataXml } from './zotero-doc-props'
export { CITATION_FIELD_RE } from './citation-fields'
export {
  convertibleHyperlink,
  lineUnitTwips,
  SIMPLE_INLINE_FIELD_RE,
  themedRFonts,
} from './parse-props'
export { bookmarkNamesOf } from './parse-props'
export { readThemeColors, readThemeFonts } from './theme'
export {
  DEFAULT_SPIN_COUNT,
  MAX_SPIN_COUNT,
  hashProtectionPassword,
  resolveSpinCount,
  verifyProtectionPassword,
} from './protection'
export {
  decodeSymbolChar,
  decodeSymbolText,
  isSymbolFont,
  symbolGlyph,
  symbolPuaChar,
  toSymbolPua,
} from './symbol-fonts'
export {
  bulletMarkerScale,
  computeListMarkerInfos,
  computeListMarkers,
  computeListValues,
  customEnumItems,
  formatNumber,
  markerTabAdvance,
  type ListItemRef,
  type ListMarkerInfo,
} from './list-markers'

export { previewFontSettings } from './font-settings'
export { paraIdOf } from './para-id'
