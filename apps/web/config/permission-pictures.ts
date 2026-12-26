// SPDX-License-Identifier: Apache-2.0
import type { Plugin } from 'vite'

// Only the empty lists use these PNGs. The grid paints a different one behind protected cells.
const pictures =
  /const (?:UserEmptyBase64|panelListEmptyBase64) = ("data:image\/png;base64,([^"]+)")/g

export const permissionPictures = {
  name: 'gladoffice-permission-pictures',
  apply: 'build',
  transform(code, id) {
    if (!id.endsWith('/@univerjs/sheets-ui/lib/es/index.js')) return
    for (const [, url, data] of code.matchAll(pictures)) {
      const ref = this.emitFile({
        type: 'asset',
        name: 'sheets-permission.png',
        source: Buffer.from(data, 'base64'),
      })
      // The detail panel repeats the user list's picture verbatim.
      code = code.replaceAll(url, `import.meta.ROLLUP_FILE_URL_${ref}`)
    }
    return code
  },
} satisfies Plugin
