// SPDX-License-Identifier: Apache-2.0
/**
 * Whether an error is a failed load of a build script or style, in any browser's words: the
 * connection was gone, or a release removed the file. A page and a worker keep an `import()`
 * that failed as failed for as long as they live, so only a new worker asks the network again
 * (docs/spec/shell.md, No editor before the first open).
 */
export function isStaleChunkError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return /dynamically imported module|Importing a module script failed|not a valid JavaScript MIME type|Unable to preload CSS/i.test(
    message,
  )
}
