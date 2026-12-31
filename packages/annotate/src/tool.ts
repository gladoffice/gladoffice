// SPDX-License-Identifier: Apache-2.0
/**
 * `annotations_read` (docs/spec/ai.md, Annotate for AI): the set the user sent, listed
 * only while there is one. A live-editor tool, like `render`.
 */
import type { AgentToolCapability, ToolExecution } from '@gladoffice/platform'
import type { SentAnnotation } from './state.svelte'

export const ANNOTATIONS_READ = 'annotations_read'

export const ANNOTATIONS_TOOL: AgentToolCapability = {
  tool: {
    name: ANNOTATIONS_READ,
    description:
      'The marks, numbered pins with notes and comment the user drew over a page and sent for you, with the elements under each, plus a picture of the page with the marks and a clean one. Read it when the user asks you to check their annotations.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  effect: 'read',
}

/** One line for the editor's context while a set waits to be read. */
export const annotationsWaiting = (sent: SentAnnotation) =>
  `The user sent annotations on page ${sent.pageIndex} for you: read them with ${ANNOTATIONS_READ}.`

export function readAnnotations(sent: SentAnnotation): ToolExecution {
  return {
    output: sent.text,
    summary: `Read the annotations on page ${sent.pageIndex}`,
    images: sent.images,
  }
}
