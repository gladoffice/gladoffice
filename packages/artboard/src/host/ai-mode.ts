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
export const copiesPrompt = (): boolean =>
  typeof document !== 'undefined' &&
  document.documentElement.dataset.gladofficeAiDirect === 'prompt'
