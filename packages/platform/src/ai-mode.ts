// SPDX-License-Identifier: Apache-2.0
/**
 * Whether the user's AI provider is copy prompt (docs/spec/ai-copy-prompt.md, 5): the editor
 * frame flags its root (`data-gladoffice-ai-direct="prompt"`), and the controls that would
 * call a provider themselves send their request through the dock instead. Read at the click.
 */
/**
 * The AI settings' generation now, read from the shell's key-free offer (docs/spec/ai.md,
 * Keys stay in the shell) with no code to load: taken at a click, so a request made later
 * goes only to the provider chosen then. Undefined where the shell offers none.
 */
export const aiGenerationNow = (): number | undefined => {
  try {
    const top = window.top as { __gladofficeAiShell?: { access(): { generation: number } } }
    return top.__gladofficeAiShell?.access().generation
  } catch {
    return undefined
  }
}
/**
 * Whether a control that asks the provider itself has one: not without a provider, and not with a
 * local agent, which has no endpoint. With copy prompt the dock takes the request.
 */
export const canAskAi = (): boolean => {
  const { gladofficeAi, gladofficeAiDirect } = document.documentElement.dataset
  return gladofficeAi !== 'off' && gladofficeAiDirect !== 'off'
}

declare const __GLADOFFICE_TRANSLATE__: string | undefined
/**
 * Whether the device translates documents (docs/spec/translate-offline.md): not in a build without
 * the `translate` pack, whose controls then wait for a provider.
 */
export const translatesHere = (): boolean =>
  typeof __GLADOFFICE_TRANSLATE__ === 'undefined' || __GLADOFFICE_TRANSLATE__ !== 'off'

export const copiesPrompt = (): boolean =>
  typeof document !== 'undefined' &&
  document.documentElement.dataset.gladofficeAiDirect === 'prompt'
