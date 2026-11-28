// SPDX-License-Identifier: Apache-2.0
// Types for model-sources.mjs (plain JavaScript, run by Node and bundled by the shell).

export interface ModelSource {
  field: 'element' | 'flyThrough' | 'object'
  holder: { src: string; bounds?: unknown }
  page?: number
  remove: () => void
}

export const MODEL_REF: 'model:'

export function modelRefId(src: unknown): string | undefined

export function forEachModelSource(
  template: { flyThrough?: unknown; pages?: unknown[] },
  fn: (source: ModelSource) => void,
): void
