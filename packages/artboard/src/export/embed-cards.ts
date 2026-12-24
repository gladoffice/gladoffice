// SPDX-License-Identifier: Apache-2.0
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { embedPlaceholderSvg } from '../embed/embed'
import type { CanvasElement } from '../types'

/** Draws each embed in a page's markup as its placeholder card, without its address: a video
 * project makes no outside request (docs/spec/video.md, 5, Contract, and 13). */
export function embedCards(root: ParentNode, els: ReadonlyMap<string, CanvasElement>): void {
  for (const node of Array.from(root.querySelectorAll<HTMLElement>('[data-el-id]'))) {
    const el = els.get(node.getAttribute('data-el-id') ?? '')
    const box = el?.type === 'embed' ? node.querySelector('.artboard-embed') : null
    if (box && el?.type === 'embed')
      box.innerHTML = trustedHtml(embedPlaceholderSvg({ ...el, src: undefined, code: '' }))
  }
}
