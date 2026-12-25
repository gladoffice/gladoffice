// SPDX-License-Identifier: Apache-2.0
/**
 * The engine functions the page needs only on use, as one lazy module: a parse the worker
 * cannot do (it has a copy of its own) and the preview of changed styles.
 */
export {
  buildBlankDocx,
  parseDocx,
  previewFontSettings,
  setAltChunkHtmlConverter,
  settleOutside,
} from '@gladoffice/docx-engine'
