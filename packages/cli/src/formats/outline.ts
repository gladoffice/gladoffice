// SPDX-License-Identifier: Apache-2.0
// `convert <docx|md> --to glad|site|video`: a document's headings and lists as a presentation
// (docs/spec/conversions.md, 12), plain or in a template's design, or that as a website or a
// video (14).
import { deckTurn, type DeckTurn } from '@gladoffice/artboard/agent/deck-turn'
import { outlineContent, outlineDeck } from '@gladoffice/artboard/agent/outline-content'
import { flagBool, type ParsedArgs } from '../args'
import type { Produced } from '../exports/types'
import type { CommandContext } from '../registry'
import { CliError, EXIT } from '../result'
import { serializeDesign } from './design'
import { layContent, templateFlag, warnMissingImages } from './design-templates'
import { picturesLeftOut } from './markdown'

export async function outlineDesign(
  markdown: string,
  name: string,
  to: 'glad' | DeckTurn,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<Produced> {
  const outline = outlineContent(markdown, name, to === 'site')
  if (!outline)
    throw new CliError(
      EXIT.conversion,
      'the document has no text for slides, or more main headings than the 60 slides of a deck',
      undefined,
      { reason: 'conversion_failed' },
    )
  if (outline.pictures) ctx.warn(picturesLeftOut(outline.pictures))
  const template = await templateFlag(args, ctx)
  const plain = outlineDeck(outline)
  const { doc, detail } = template
    ? layContent(
        { ...plain, width: template.width, height: template.height },
        outline.slides,
        template,
        'deck',
      )
    : { doc: plain, detail: { template: null, slides: plain.pages.length } }
  warnMissingImages(detail, ctx)
  const made = to === 'glad' ? doc : deckTurn(doc, to, flagBool(args, 'notes'))
  return { bytes: await serializeDesign(made), detail }
}
