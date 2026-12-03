// SPDX-License-Identifier: Apache-2.0
/**
 * Loads of decorative parts, such as the AI mark (docs/spec/ai.md, The AI mark). A failed
 * load is no new release: its error carries a mark the shell's chunk handler reads
 * (`apps/web/src/stale-build.ts`, the same `Symbol.for` key, so the shell imports nothing
 * from here), and it never reloads the page.
 */
const OPTIONAL = Symbol.for('gladoffice.optional-load')

/** `load`, whose failure is marked as optional */
export function optional<T>(load: Promise<T>): Promise<T> {
  return load.catch((error: unknown) => {
    if (error && typeof error === 'object') Object.assign(error, { [OPTIONAL]: true })
    throw error
  })
}

/**
 * A decorative part loaded once per page: a failed load is remembered until the next page
 * load, as browsers keep a failed module for the page anyway.
 */
export function optionalOnce<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | undefined
  return () => (pending ??= optional(load()))
}
