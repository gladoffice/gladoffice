// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF editor's stores (docs/spec/pdf-parity-plan.md, B6b): state in a `$state.raw`
 * rune behind the `getState` / `setState` / `subscribe` shape the editor's actions use.
 * Components read `store.current`, which is reactive; `getState()` is not tracked, so an
 * action called from an effect does not make that effect depend on the whole store.
 */
type Listener<S> = (state: S, previous: S) => void;
type SetState<S> = (
  partial: Partial<S> | S | ((state: S) => Partial<S> | S),
  replace?: boolean,
) => void;

export interface Store<S> {
  getState(): S;
  setState: SetState<S>;
  subscribe(listener: Listener<S>): () => void;
  /** the state, read reactively */
  readonly current: S;
}

export function createStore<S extends object>(
  initializer: (set: SetState<S>, get: () => S) => S,
): Store<S> {
  const listeners = new Set<Listener<S>>();
  let state: S;
  let reactive = $state.raw<S>(undefined as unknown as S);
  const getState = () => state;
  const setState: SetState<S> = (partial, replace) => {
    const next = typeof partial == 'function' ? partial(state) : partial;
    if (Object.is(next, state)) return;
    const previous = state;
    state = replace ? (next as S) : Object.assign({}, state, next);
    reactive = state;
    for (const listener of listeners) listener(state, previous);
  };
  state = reactive = initializer(setState, getState);
  return {
    getState,
    setState,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get current() {
      return reactive;
    },
  };
}
