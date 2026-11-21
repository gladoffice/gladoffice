// SPDX-License-Identifier: Apache-2.0
/** Runs `read` in a root effect, as a component would; returns the cleanup. */
export function watchEffect(read: () => void): () => void {
  return $effect.root(() => {
    $effect(() => read());
  });
}
