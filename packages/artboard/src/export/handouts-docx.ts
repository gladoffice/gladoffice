// SPDX-License-Identifier: Apache-2.0
// The Word engine's part handouts need. Importing the engine itself on demand would keep every
// export of it in the bundle, the style sets and Office themes too.
export {
  buildBlankDocx,
  generateTableModelXml,
  parseDocx,
  saveDocx,
  standInPictures,
} from '@gladoffice/docx-engine'
