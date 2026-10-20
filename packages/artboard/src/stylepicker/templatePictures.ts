// SPDX-License-Identifier: Apache-2.0
// A template's pictures chosen for a style (docs/spec/editors.md, Pictures for a style):
// the document created from it and its gallery card get the same pictures (the template
// id seeds the ranking).
import type { PictureLibrary } from '../components/config'
import type { Template } from '../types'
import { fillPictureSlots, pictureSlots } from '../utils/pictureSlots'
import type { StyleBrowse } from './types'

/** how many similar styles the ranking reads */
export const SIMILAR_STYLES = 24

/**
 * `template` with its picture slots filled for `style` (a copy), or `template` itself when
 * it has no slots. `browse` gives the similar styles; without it only the style's own
 * pictures rank above the rest. Rejects when the library cannot load.
 */
export async function templateInStylePictures(
  template: Template,
  style: string,
  pictures: PictureLibrary,
  browse?: Pick<StyleBrowse, 'similar'>,
): Promise<Template> {
  const refs = pictureSlots(template)
  if (!refs.length) return template
  const choices = await pictures.choose(
    refs.map((ref) => ref.slot),
    style,
    {
      seed: template.id,
      ...(browse ? { similar: (id: string) => browse.similar(id, SIMILAR_STYLES) } : {}),
    },
  )
  if (!choices.some(Boolean)) return template
  return fillPictureSlots(template, refs, choices, (name) => pictures.url(name))
}
