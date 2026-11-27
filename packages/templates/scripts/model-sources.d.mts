// SPDX-License-Identifier: MIT
// Types for model-sources.mjs (the rules: packages/artboard/src/template-rules/model-sources.d.mts).
export * from '../../artboard/src/template-rules/model-sources.mjs'

export const MODEL_FILES: string

export function libraryModelIds(): Set<string>

export function libraryModelFile(id: string): string | null

export function inlineModelsFromDisk<T>(t: T): { template: T; missing: string[] }
