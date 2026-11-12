// SPDX-License-Identifier: Apache-2.0
// Write the file list for a trimmed soffice.data: everything but the fonts (we serve our
// own), the icon theme, the gallery and the sample documents. One text font stays:
// with only OpenSymbol left, it becomes LibreOffice's default and fallback font, and Word
// 97 and PowerPoint exports then mark the text's fonts as symbol fonts. Pack it with
// Emscripten's file_packager.py --separate-metadata (see README.md).
// usage: node trim-data.mjs <core dir> > trimmed.filelist
import { readFileSync } from 'node:fs'

const core = process.argv[2]
const meta = JSON.parse(readFileSync(`${core}/instdir/program/soffice.data.js.metadata`, 'utf8'))
// (a rebuilt tree can list a font file under its absolute build path: dropped as well)
const drop =
  /\/instdir\/share\/fonts\/|images_colibre|^\/instdir\/share\/gallery\/|^\/android\/|intro(-highres)?\.png/
const keep = /^\/instdir\/share\/fonts\/truetype\/LiberationSans-Regular\.ttf$/
for (const f of meta.files)
  if (keep.test(f.filename) || !drop.test(f.filename))
    console.log(`${core}${f.filename}@${f.filename}`)
