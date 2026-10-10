// SPDX-License-Identifier: Apache-2.0
import { loadDocsAgentPresets } from '@gladoffice/docs-core/ai/agent-presets'

// Loaded while the test file imports, outside any test's own timeout.
const presets = await loadDocsAgentPresets('en')

/** The prompt the dock sends for a Docs preset ID, as the launcher builds it. */
export async function presetPrompt(id: unknown, selectedText = ''): Promise<string> {
  const preset = presets.find((entry) => entry.id === id)
  if (!preset) throw new Error(`Unknown Docs preset ${String(id)}`)
  return preset.selectionText ? preset.prompt.replaceAll('{text}', selectedText) : preset.prompt
}
