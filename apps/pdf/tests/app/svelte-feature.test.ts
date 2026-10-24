// SPDX-License-Identifier: Apache-2.0
import { fireEvent } from '@testing-library/dom';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { createComponentProps } from '@gladoffice/ui/svelte/component-props';
import { afterEach, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import FeatureProbe from './fixtures/FeatureProbe.svelte';

afterEach(cleanupSvelte);

it('PDF feature props preserve raw document identity across live language updates', () => {
  const owner = { native: new Uint8Array([1, 2]), page: { ptr: 123 } };
  const onInspect = vi.fn();
  const onDispose = vi.fn();
  const props = createComponentProps({ owner, lang: 'en', onInspect, onDispose });
  const view = renderSvelte(FeatureProbe, props);
  const button = view.getByRole('button');
  button.focus();
  fireEvent.click(button);
  flushSync();
  expect(onInspect).toHaveBeenLastCalledWith(owner);
  expect(onInspect.mock.calls[0]![0]).toBe(owner);
  flushSync(() => {
    props.lang = 'fr';
  });
  expect(view.getByRole('button')).toBe(button);
  expect(button).toHaveTextContent('fr:1');
  expect(button).toHaveFocus();
  expect(onDispose).not.toHaveBeenCalled();
});

it('PDF feature unmount disposes its Svelte instance and pending callbacks', async () => {
  const onInspect = vi.fn();
  const onDispose = vi.fn();
  const view = renderSvelte(FeatureProbe, { owner: {}, lang: 'en', onInspect, onDispose });
  window.dispatchEvent(new Event('pdf-feature-probe'));
  expect(onInspect).toHaveBeenCalledTimes(1);
  await view.unmount();
  flushSync();
  window.dispatchEvent(new Event('pdf-feature-probe'));
  expect(onInspect).toHaveBeenCalledTimes(1);
  expect(onDispose).toHaveBeenCalledTimes(1);
});
