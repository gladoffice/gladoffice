// SPDX-License-Identifier: Apache-2.0
// Importing a DESIGN.md (docs/spec/stylepick.md 8.1, Importing a DESIGN.md as a theme): the
// host's engine reads the file and applies its colour, fonts and corners; the editor loads
// the fonts and fits the text again before the one commit, as for any design change.
import { produce } from 'immer'
import manifest from '@gladoffice/fonts/hosted/manifest.json'
import { finishRestyle, type RestyleDeps } from './restyle'
import type { BrandKit, BrandPlaced } from './brand'
import type { DesignApplied, DesignMdReport, DesignService } from './service'

export type { BrandKit }

const norm = (family: string) => family.toLowerCase().replace(/[\s_-]+/g, '')
let served: Map<string, string> | undefined

/** the family of that name we serve (case and spacing ignored), else undefined */
export function servedFamily(family: string): string | undefined {
  served ??= new Map(
    Object.entries(manifest.families as Record<string, { math?: boolean }>)
      .filter(([, h]) => !h.math)
      .map(([f]) => [norm(f), f]),
  )
  return served.get(norm(family))
}

/**
 * The document in the design of a DESIGN.md (its text) or a brand kit, finished and ready to
 * commit, with what changed.
 */
export async function importDesignMdDocument(
  doc: Parameters<NonNullable<DesignService['importDesignMd']>>[0],
  service: DesignService,
  source: string | BrandKit,
  deps: RestyleDeps = {},
): Promise<DesignApplied & { report: DesignMdReport }> {
  if (!service.importDesignMd) throw new Error('the design engine cannot import a DESIGN.md')
  const options = { has: servedFamily }
  if (typeof source === 'string') {
    const applied = await service.importDesignMd(doc, source, options)
    return { ...(await finishRestyle(applied, deps)), report: applied.report }
  }
  const [{ brandMarkdown, placeBrand, readLogo }, { picturePixels, within }] = await Promise.all([
    import('./brand'),
    import('../utils/picture-pixels'),
  ])
  const drawn = (src: string) => picturePixels(src, (w, h) => within(1024, w, h))
  const logo = readLogo(await (deps.pixels ?? drawn)(source.src))
  const applied = await service.importDesignMd(doc, brandMarkdown(source, logo), options)
  const done = await finishRestyle(applied, deps)
  let brand: BrandPlaced | undefined
  const placed = produce(done.doc, (draft) => {
    brand = placeBrand(draft as typeof done.doc, source, logo)
  })
  return { ...done, doc: placed, report: { ...applied.report, brand } }
}

/** whether an error is a DESIGN.md without colour tokens */
export const noTokens = (error: unknown): boolean =>
  !!error && typeof error === 'object' && (error as { code?: unknown }).code === 'no-tokens'
