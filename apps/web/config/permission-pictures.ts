// SPDX-License-Identifier: Apache-2.0
import sharp from 'sharp'
import type { Plugin } from 'vite'

// Only the empty lists use these PNGs. The grid paints a different one behind protected cells.
const pictures =
  /(?:const (?:UserEmptyBase64|panelListEmptyBase64) = |img: )("data:image\/(png|jpeg);base64,([^"]+)")/g

export const listPictures = {
  name: 'gladoffice-list-pictures',
  apply: 'build',
  async transform(code, id) {
    if (!/\/@univerjs\/(?:sheets|docs)-ui\/lib\/es\/index\.js$/.test(id)) return
    for (const [, url, format, data] of code.matchAll(pictures)) {
      const ref = this.emitFile({
        type: 'asset',
        name: 'sheets-list.webp',
        source: await sharp(Buffer.from(data, 'base64'))
          .webp({ lossless: format === 'png', quality: 90 })
          .toBuffer(),
      })
      // The detail panel repeats the user list's picture verbatim.
      code = code.replaceAll(url, `import.meta.ROLLUP_FILE_URL_${ref}`)
    }
    return code
  },
} satisfies Plugin
