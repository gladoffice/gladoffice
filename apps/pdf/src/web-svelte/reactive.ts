// SPDX-License-Identifier: Apache-2.0
/** Reactive reads of the PDF editor's stores and UI language for Svelte components. */
import { createSubscriber } from 'svelte/reactivity';
import { i18next } from '@/app/i18n';

/**
 * A store (zustand, or the text editor's store) read reactively:
 * `const view = watch(useViewStore)`, then `view.current.zoom` in markup or `$derived`.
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

const languageChanged = createSubscriber((update) => {
  i18next.on('languageChanged', update);
  return () => i18next.off('languageChanged', update);
});

/** i18next's `t`, read again when the UI language changes. */
export const t = ((...args: unknown[]) => {
  languageChanged();
  return (i18next.t as unknown as (...args: unknown[]) => string)(...args);
}) as unknown as typeof i18next.t;

/** The current UI language, for the Svelte features that take a `lang` prop. */
export function lang(): string {
  languageChanged();
  return i18next.language;
}
