// SPDX-License-Identifier: Apache-2.0
/** Reactive reads for Svelte components: the UI language and the stores that are not runes. */
import { createSubscriber } from 'svelte/reactivity';

export { lang, t } from '@/app/i18n.svelte';

/**
 * A store outside the PDF editor's own (the text editor's store, a preference) read
 * reactively: `const editor = watch(editorStore)`, then `editor.current.x` in markup or
 * `$derived`. The editor's own stores give `store.current` themselves.
 */
export function watch<S>(store: { getState(): S; subscribe(listener: () => void): () => void }): {
  readonly current: S;
} {
  const subscribe = createSubscriber((update) => store.subscribe(() => update()));
  return {
    get current() {
      subscribe();
      return store.getState();
    },
  };
}
