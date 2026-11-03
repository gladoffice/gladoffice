// SPDX-License-Identifier: Apache-2.0
// Style prompts over the same static data folder as the picker (stylepick.md §8.1).
import { promptPath, stylePrompt, type StylePromptData } from '@gladoffice/stylepick/prompt'
import type { StylePickerService } from '@gladoffice/artboard/style-picker'
import type { ReadData } from './stylepick-data'

/** Read only the requested language bucket; the entry handles unsupported languages. */
export function createPrompts(read: ReadData): StylePickerService['prompt'] {
  return async (style, options) => {
    const path = promptPath(style, options.lang)
    const file = (await read(path)) as Record<string, StylePromptData>
    const text = await stylePrompt(file, style, options)
    if (!text) throw new Error(`${path}: no prompt for ${style}`)
    return text
  }
}
