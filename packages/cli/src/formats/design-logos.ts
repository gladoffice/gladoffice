// SPDX-License-Identifier: Apache-2.0
// The command line's side of the design op `applyBrand` (docs/spec/stylepick.md 8.1, A brand
// kit): the logo's pixels read before the batch runs, by the reader `removeBackground` uses.
import { readLogo, type Logo } from '@gladoffice/artboard/restyle/brand'
import type { OpFailure } from '@gladoffice/platform/op-catalog'
import type { CommandContext } from '../registry'
import { elementPixels } from './design-cutouts'
import { pictureBrowser } from './image-browser'

export async function designLogos(
  ops: unknown[],
  ctx: CommandContext,
): Promise<{ logos?: Map<string, Logo> } | { failure: OpFailure }> {
  const wanted = ops.flatMap((raw, index) => {
    const { op, src } = (raw ?? {}) as { op?: unknown; src?: unknown }
    return op === 'applyBrand' && typeof src === 'string' ? [{ index, src }] : []
  })
  if (!wanted.length) return {}
  const browser = pictureBrowser(ctx.env)
  const logos = new Map<string, Logo>()
  try {
    for (const { index, src } of wanted) {
      const fail = (error: string) => ({
        failure: { index, op: 'applyBrand', error, reason: 'op_rejected' as const },
      })
      if (!/^data:image\//i.test(src))
        return fail('src must be an image file, a library picture id or a data:image URL')
      try {
        const { width: w, height: h, data } = await elementPixels(src, 'logo', browser, ctx)
        logos.set(src, readLogo({ w, h, data }))
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error))
      }
    }
  } finally {
    await browser.close()
  }
  return { logos }
}
