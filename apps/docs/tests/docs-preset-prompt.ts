// SPDX-License-Identifier: Apache-2.0
import { loadDocsAgentPresets } from '@gladoffice/docs-core/ai/agent-presets'

/** The prompt the dock sends for a Docs preset ID, as the launcher builds it. */
export async function presetPrompt(id: unknown, selectedText = ''): Promise<string> {
  const preset = (await loadDocsAgentPresets('en')).find((entry) => entry.id === id)
  if (!preset) throw new Error(`Unknown Docs preset ${String(id)}`)
  return preset.selectionText ? preset.prompt.replaceAll('{text}', selectedText) : preset.prompt
}
