// SPDX-License-Identifier: Apache-2.0
// Write the file list for a trimmed soffice.data: everything but the fonts (we serve our
// own), the icon theme, the gallery and the sample documents. Pack it with Emscripten's
// file_packager.py --separate-metadata (see README.md).
// usage: node trim-data.mjs <core dir> > trimmed.filelist
import { readFileSync } from 'node:fs'

const core = process.argv[2]
const meta = JSON.parse(readFileSync(`${core}/instdir/program/soffice.data.js.metadata`, 'utf8'))
const drop =
  /^\/instdir\/share\/fonts\/|images_colibre|^\/instdir\/share\/gallery\/|^\/android\/|intro(-highres)?\.png/
for (const f of meta.files)
  if (!drop.test(f.filename)) console.log(`${core}${f.filename}@${f.filename}`)
