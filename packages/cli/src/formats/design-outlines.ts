// SPDX-License-Identifier: Apache-2.0
// The command line's side of the design op `textToOutlines` (docs/spec/editors/design-formatting.md,
// Convert to outlines): the letters from the GladOffice font files, the lines from their widths.
import { outlineContext, needsOutlines } from '@gladoffice/artboard/agent/outline-ops'
import type { ArtboardDocument, TextElement } from '@gladoffice/artboard/types'
import { hostedFontsDir } from '../resources'
import { fontFiles } from './svg-fonts'

export async function designOutlines(
  ops: unknown[],
  doc: ArtboardDocument,
  env: NodeJS.ProcessEnv,
) {
  if (!needsOutlines(ops)) return {}
  const [{ fileShapes }, { cliLayouter }, { usage }] = await Promise.all([
    import('@gladoffice/artboard/fonts/file-shapes'),
    import('./font-layouter'),
    import('@gladoffice/artboard/fonts/embed'),
  ])
  const dir = hostedFontsDir(env)
  const layouter = await cliLayouter(env)
  return outlineContext(ops, doc, (el: TextElement) => {
    const used = usage([{ elements: [el] }] as never)
    const chars = new Set([...used.values()].flatMap((u) => [...u.chars]))
    return fileShapes(dir ? fontFiles(dir, [...used.keys()], chars) : [], layouter)(el)
  })
}
