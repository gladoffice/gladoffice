// SPDX-License-Identifier: Apache-2.0
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { SvelteFeature } from '@/app/components/SvelteFeature';
import FeatureProbe from './fixtures/FeatureProbe.svelte';

afterEach(cleanup);

it('PDF feature props preserve raw document identity across live language updates', () => {
  const owner = { native: new Uint8Array([1, 2]), page: { ptr: 123 } };
  const onInspect = vi.fn();
  const onDispose = vi.fn();
  const view = render(
    <SvelteFeature component={FeatureProbe} props={{ owner, lang: 'en', onInspect, onDispose }} />,
  );
  const button = view.getByRole('button');
  button.focus();
  fireEvent.click(button);
  flushSync();
  expect(onInspect).toHaveBeenLastCalledWith(owner);
  expect(onInspect.mock.calls[0]![0]).toBe(owner);
  view.rerender(
    <SvelteFeature component={FeatureProbe} props={{ owner, lang: 'fr', onInspect, onDispose }} />,
  );
  expect(view.getByRole('button')).toBe(button);
  expect(button).toHaveTextContent('fr:1');
  expect(button).toHaveFocus();
  expect(onDispose).not.toHaveBeenCalled();
});

it('PDF feature unmount disposes its Svelte instance and pending callbacks', () => {
  const onInspect = vi.fn();
  const onDispose = vi.fn();
  const view = render(
    <SvelteFeature
      component={FeatureProbe}
      props={{ owner: {}, lang: 'en', onInspect, onDispose }}
    />,
  );
  window.dispatchEvent(new Event('pdf-feature-probe'));
  expect(onInspect).toHaveBeenCalledTimes(1);
  view.unmount();
  flushSync();
  window.dispatchEvent(new Event('pdf-feature-probe'));
  expect(onInspect).toHaveBeenCalledTimes(1);
  expect(onDispose).toHaveBeenCalledTimes(1);
});
