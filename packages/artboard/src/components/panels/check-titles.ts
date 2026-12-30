// SPDX-License-Identifier: Apache-2.0
import type { CriticCheck } from '../../agent/critic-types'
import type { MessageKey } from '../../i18n/en'

/** Each check's finding in words; a check of websites or of the AI's own work has none and is not shown. */
export const CHECK_TITLES: Partial<Record<CriticCheck, MessageKey>> = {
  overflow: 'Text does not fit its box',
  'letter-spacing': 'Letters are too far apart',
  'off-page': 'Text runs off the page',
  overlap: 'Text overlaps or is covered',
  crossing: 'A line or shape crosses the text',
  leftover: 'Placeholder text is left',
  'text-on-picture': 'Text is hard to read on the picture',
  contrast: 'Text has low contrast',
  'small-text': 'Text is too small',
  orphan: 'One word is alone on the last line',
  kinsoku: 'A line breaks at the wrong punctuation',
  misaligned: 'Elements almost line up',
  'uneven-gaps': 'Gaps are uneven',
  'empty-area': 'A large area is empty',
  'hollow-box': 'A box is almost empty',
  fonts: 'Too many fonts',
  colors: 'Too many colors',
  stretched: 'The picture is stretched',
  upscaled: 'The picture is enlarged too much',
  'empty-frame': 'A picture frame is empty',
}
