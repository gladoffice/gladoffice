// SPDX-License-Identifier: Apache-2.0
// svg_apply's replaceMarkup (docs/spec/svg-editor.md, AI and Code mode): the drawing replaced
// by SVG markup through Code mode's own reading, which loads only for a batch that has the op.
import { OpError } from '@gladoffice/platform/op-catalog'
import type { Project } from '../model/types'

export type MarkupReader = (
  markup: string,
  name: string,
) => { project: Project; warnings: string[] }

export async function markupReader(ops: unknown[]): Promise<MarkupReader | undefined> {
  if (!ops.some((raw) => (raw as { op?: unknown } | null)?.op === 'replaceMarkup')) return
  const [{ drawingFromMarkup }, { translate }] = await Promise.all([
    import('../io/svg-file'),
    import('../i18n'),
  ])
  return (markup, name) => {
    const read = drawingFromMarkup(markup, name)
    const warnings = read.warnings.map((w) =>
      typeof w === 'string' ? w : translate('en', w.key, w.vars),
    )
    return { project: read.project, warnings }
  }
}

export function replaceMarkupOp(
  project: Project,
  op: Record<string, unknown>,
  context: { markup?: MarkupReader; warnings: { code: string; message: string }[] },
): Project {
  if (!context.markup) throw new OpError('replaceMarkup needs the async batch runner')
  let read: ReturnType<MarkupReader>
  try {
    read = context.markup(String(op.markup), project.name)
  } catch (error) {
    throw new OpError(`the markup cannot be read: ${(error as Error).message}`)
  }
  for (const message of read.warnings) context.warnings.push({ code: 'svg_import', message })
  return read.project
}
