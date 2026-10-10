// SPDX-License-Identifier: Apache-2.0
export function runtimeRoot(setup: () => void): () => void {
  return $effect.root(setup)
}
