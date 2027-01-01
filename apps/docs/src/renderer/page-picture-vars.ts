// SPDX-License-Identifier: Apache-2.0
import type { PagePicture } from '@gladoffice/docx-engine'

/** the custom properties styles-canvas.css draws the page background's picture with */
export const pagePictureVars = (picture: PagePicture | undefined): Record<string, string> =>
  picture
    ? {
        '--page-picture': `url("${picture.src}")`,
        '--page-picture-size': picture.widthPx ? `${picture.widthPx}px auto` : 'auto',
        // a page break inside a paragraph or table lets the picture through
        '--page-gap-bg': 'transparent',
      }
    : {}
