// SPDX-License-Identifier: Apache-2.0
/**
 * What the AI provider in use can make (docs/spec/generated-pictures.md): `pictures`, or
 * `fill` for pictures and a masked fill. The shell tells each editor frame, which keeps it on
 * its root; CSS hides controls by it, and menus and tool lists read it here when they open.
 */
export type AiMakes = 'none' | 'pictures' | 'fill'

export function setAiMakes(makes: AiMakes): void {
  document.documentElement.dataset.gladofficeAiMakes = makes
}

export function aiMakes(): AiMakes {
  if (typeof document === 'undefined') return 'none'
  const { gladofficeAi, gladofficeAiMakes: makes } = document.documentElement.dataset
  return gladofficeAi !== 'off' && (makes === 'pictures' || makes === 'fill') ? makes : 'none'
}
