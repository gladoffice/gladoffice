// SPDX-License-Identifier: Apache-2.0
import type { ImageBlock, IrPage } from '../ir'

declare module '../ir' {
  interface ImageBlock {
    /** pinned to the page: it leaves the horizontal margins to the text */
    outsideMargins?: true
  }
}

export const isOutsideMargins = (block: ImageBlock): boolean => block.outsideMargins === true

/** Pictures behind the text no longer measure the page's horizontal margins */
export function leaveBehindFloatsOutOfMargins(pages: readonly IrPage[]): void {
  for (const page of pages)
    for (const block of page.blocks)
      if (block.kind === 'image' && block.float?.wrap === 'behind') block.outsideMargins = true
}
