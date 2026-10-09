// SPDX-License-Identifier: Apache-2.0
// The shell runs the design editor as an island (one iframe per document): the
// editor keeps its state in module-level stores, so each document needs its own
// JavaScript realm. The template library loads with it, never with the shell.
import type { EditorContext } from '@gladoffice/platform'
import type { SemanticRequest } from './export/semantic'
import type { ArtboardEditorHandle } from './mount'

export async function mountEditor(
  container: HTMLElement,
  context: EditorContext,
): Promise<ArtboardEditorHandle> {
  const [{ mountEditor: mount }, { templateLibrary }] = await Promise.all([
    import('./mount'),
    import('@gladoffice/templates'),
  ])
  return mount(container, { ...context, templates: templateLibrary, askAi })
}

/** One request to the user's own provider, loaded only when asked. */
async function askAi(request: SemanticRequest): Promise<string> {
  const { complete, getConfiguration } = await import('@gladoffice/ai-web')
  const config = await getConfiguration()
  if (!config) throw new Error('No AI provider is set up.')
  const reply = await complete(config, {
    system: request.system,
    messages: [
      { role: 'user', text: request.text, images: request.image ? [request.image] : undefined },
    ],
    maxTokens: 16_000,
  })
  return reply.text
}
