// SPDX-License-Identifier: Apache-2.0
// What GladOffice uses of the engine beyond upstream's index.ts.
export { injectIntoSectPr } from '../section'
export { blockRunGroups } from '../parse-block-passes'
export { convertibleHyperlink, themedRFonts } from '../parse-props'
export { countChanges, settleInBody } from './changes-outside'
export { fieldsAsText, labelSheet, repeatRows } from './merge-markup'
export { replaceInPart, type FindHits } from './replace-text'
export { replaceOutside, settleOutside } from './settle-outside'
export {
  paragraphRevisionXml,
  readParagraphRevision,
  setMarkRevisions,
  unwrapBlockRevision,
} from './block-revision-xml'
export { PLUGIN_CITATION_FIELD_RE, RUN_GROUP_FIELD_RE } from './citation-fields'
export { blockLocks, controlLock, type ControlLock } from './control-locks'
export type { DocumentPass } from './document-pass'
export { holdsParagraphs } from './inline-sdt'
export { drawingCrop, drawingRunImage, hfDrawingImage } from './drawing-images'
export { isAnchorRun } from './hf-picture-lines'
export { emptyFieldLabel } from './field-code'
export { lineUnitTwips, ownUnits, withKeptUnits } from './line-units'
export { LINKED_PICTURE_PLACEHOLDER } from './linked-picture'
export { displayMathAlign } from './math'
export {
  BLANK_BULLET_NUM_ID,
  BLANK_ORDERED_NUM_ID,
  customLevelFromNumberingLevel,
  lumHex,
  nextNoteId,
  numberingLevelFromCustom,
  pictureWatermarkPreviewImage,
  tocLevelOf,
} from './page-helpers'
export type { AnchorPlacement, InlineSdt, LeftOutText, WordArtPaint } from './model'
export { editedChart, type ChartEdit } from './chart-copy'
export { standInPictures, textboxBlock } from './picture-blocks'
export type { EditorSaveBlock } from './picture-blocks'
export { paraIdOf } from './para-id'
export {
  findTableCard,
  TABLE_CARD_IDS,
  TABLE_CARDS,
  tableCardDisplay,
  type TableCard,
} from './table-cards'
export { drawingAltOf, openedAltOf, withDrawingAlt, type DrawingAlt } from './picture-alt'
export { onPicture } from './picture-runs'
export type { PagePicture } from './page-picture'
export { docxPartBase64 } from './read-part'
export { typedParas, withPPrChild } from './cell'
export { nestedTableXmls, settledNested, tableCellContents, withTables } from './nested-tables'
export { bandsInRow, controlsAround, withControlsAround } from './rows'
export { rtlByStyle } from './rtl-by-style'
export { runSides, withRunSides } from './run-sides'
export { firstElement } from './values'
