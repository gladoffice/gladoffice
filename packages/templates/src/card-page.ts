// SPDX-License-Identifier: MIT
import type { Page } from '@gladoffice/artboard/model'
import { forEachPictureSource } from '../scripts/picture-sources.mjs'

/**
 * A copy of a Home card's page 1 with its images at the size the card needs
 * (docs/spec/architecture.md, Card pictures); undefined in a build without those files.
 */
export const cardPage: ((page: Page) => Page) | undefined = import.meta.env.GLADOFFICE_CARD_PICTURES
  ? (page) => {
      const folder = new URL(import.meta.env.GLADOFFICE_CARD_PICTURES, document.baseURI)
      const copy = structuredClone(page)
      forEachPictureSource({ pages: [copy] }, ({ field, holder }) => {
        const { picture } = holder as { picture?: string }
        if (field === 'image' && picture?.endsWith('.webp'))
          holder.src = new URL(encodeURIComponent(picture), folder).href
      })
      return copy
    }
  : undefined
