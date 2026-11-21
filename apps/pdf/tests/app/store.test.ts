// SPDX-License-Identifier: Apache-2.0
import { flushSync } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import { createStore } from '@/app/stores/store.svelte';
import { watchEffect } from './helpers/watch-effect.svelte';

type Counter = { count: number; label: string; bump(): void };
const counter = () =>
  createStore<Counter>((set, get) => ({
    count: 0,
    label: 'a',
    bump: () => set({ count: get().count + 1 }),
  }));

describe('PDF store', () => {
  it('PDF store merges, replaces and notifies like before', () => {
    const store = counter();
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    const before = store.getState();
    store.getState().bump();
    expect(store.getState()).toMatchObject({ count: 1, label: 'a' });
    expect(listener).toHaveBeenCalledWith(store.getState(), before);
    store.setState((state) => ({ label: state.label + 'b' }));
    expect(store.getState().label).toBe('ab');
    // the same state object again notifies nobody
    store.setState(store.getState());
    expect(listener).toHaveBeenCalledTimes(2);
    const replaced = { count: 9, label: 'z', bump: () => {} };
    store.setState(replaced, true);
    expect(store.getState()).toBe(replaced);
    stop();
    store.setState({ count: 10 });
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('PDF store current is reactive and getState is not tracked', () => {
    const store = counter();
    const seen: number[] = [];
    const untracked: number[] = [];
    const stop = watchEffect(() => seen.push(store.current.count));
    const stopUntracked = watchEffect(() => untracked.push(store.getState().count));
    flushSync();
    store.getState().bump();
    flushSync();
    store.getState().bump();
    flushSync();
    expect(seen).toEqual([0, 1, 2]);
    expect(untracked).toEqual([0]);
    stop();
    stopUntracked();
  });
});
