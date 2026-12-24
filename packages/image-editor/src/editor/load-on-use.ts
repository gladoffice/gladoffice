// SPDX-License-Identifier: Apache-2.0
/**
 * The parts opened on use (docs/spec/image-editor.md, Budgets), through this one loader: every
 * `import()` of its own adds the list of the chunk's files to the first open. A module of its own,
 * as the CLI reads the types of `tools/context.ts` and must not reach the editor's components.
 */
export const loadOnUse = () => import('./on-use')
