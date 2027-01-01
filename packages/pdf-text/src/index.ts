// SPDX-License-Identifier: Apache-2.0
/**
 * Real, selectable text in PDFs made from laid-out HTML pages: read the words of a page
 * (`readWords`, which hides them), take a picture of the page (`pagePicture`), then draw
 * the words over it in subset embedded faces (`embedFaces`, `drawWords`).
 */
export { faceLoader, fetchFace, loadFontkit } from './faces'
export { addOutline, outlineTree, type OutlineHeading, type PdfPlace } from './outline'
export {
  addLinks,
  addPdfLink,
  drawWords,
  embedFaces,
  joinPdfs,
  NO_LIGATURES,
  type EmbeddedFace,
} from './pdf'
export { pagePicture } from './picture'
export { embedShapedFont } from './shaped-font'
export {
  asArtifact,
  drawPictureRuns,
  listItem,
  PdfTags,
  type OpenList,
  type PageRun,
  type PdfTag,
} from './tags'
export { bidiRuns } from './shaping'
export {
  fetchSubsetWasm,
  subsetter,
  type SubsetOptions,
  type Subsetter,
  type WasmSource,
} from './subset'
export {
  HIDDEN_TEXT,
  hideText,
  keepUndrawnInPicture,
  isWebLink,
  lineShows,
  shownBox,
  shownPart,
  uprightOpacity,
  pageLinks,
  notInTextLayer,
  pictureTexts,
  readWords,
  textLayer,
  type FaceChooser,
  type FaceLoader,
  type FaceSource,
  type LoadedFace,
  type PageLink,
  type Word,
} from './words'
