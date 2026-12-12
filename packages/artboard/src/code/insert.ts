// SPDX-License-Identifier: Apache-2.0
import { insertElements } from '../components/actions'
import { createCode } from './model'
import { trustScript } from './trust.svelte'

/** Insert › Code (docs/spec/code-layer.md, 6): the starter, trusted, half the page, centred */
export async function insertCode(pageWidth: number, pageHeight: number): Promise<void> {
  const el = createCode({ width: Math.round(pageWidth / 2), height: Math.round(pageHeight / 2) })
  // the user's own: it runs at once
  await trustScript(el.src)
  insertElements([el])
}
