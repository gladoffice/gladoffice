// SPDX-License-Identifier: Apache-2.0
// Korean line breaking (docs/spec/agent-editors.md): one answer for the drawing, every measurer
// and the PowerPoint export, so that they break the same lines.
import { SCRIPTS } from '@gladoffice/fonts/scripts'

const signs = (script: string) => SCRIPTS.find(({ name }) => name === script)!.re
export const HANGUL = signs('Hangul')
const OTHERS = [signs('Han'), signs('Kana')]

/**
 * Whether a text box breaks its lines between words only: Korean puts spaces there. Chinese and
 * Japanese do not, so a text that is mostly theirs still breaks between characters.
 */
export function keepsWords(text = ''): boolean {
  if (!HANGUL.test(text)) return false
  let more = 0
  for (const ch of text)
    if (HANGUL.test(ch)) more++
    else if (OTHERS.some((script) => script.test(ch))) more--
  return more > 0
}
