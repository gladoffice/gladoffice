// SPDX-License-Identifier: Apache-2.0
// Korean line breaking (docs/spec/agent-editors.md): one answer for the drawing, every measurer
// and the PowerPoint export, so that they break the same lines.
const HANGUL = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/g
const KANA_OR_HAN = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g

/**
 * Whether a text box breaks its lines between words only: Korean puts spaces there. Chinese and
 * Japanese do not, so a text that is mostly theirs still breaks between characters.
 */
export function keepsWords(text = ''): boolean {
  const hangul = text.match(HANGUL)?.length ?? 0
  return hangul > (text.match(KANA_OR_HAN)?.length ?? 0)
}
