// SPDX-License-Identifier: Apache-2.0
/**
 * Whether the user's AI provider is copy prompt (docs/spec/ai-copy-prompt.md, 5): the editor
 * frame flags its root (`data-gladoffice-ai-direct="prompt"`), and the controls that would
 * call a provider themselves send their request through the dock instead. Read at the click.
 */
export const copiesPrompt = (): boolean =>
  typeof document !== 'undefined' &&
  document.documentElement.dataset.gladofficeAiDirect === 'prompt'
