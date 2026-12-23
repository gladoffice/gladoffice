// SPDX-License-Identifier: Apache-2.0
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { flushSync } from 'svelte';
import '../engine/helpers/pdfium';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, beforeEach, expect, it } from 'vitest';
import FormsTab from '@/app/components/ribbon/tabs/FormsTab.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { annotationStore } from '@/app/stores/annotationStore';
import { viewStore } from '@/app/stores/viewStore';
import { formStore } from '@/app/forms/formActions';
import { createBlankDocument } from '@/engine/pdfium/create';
import { initI18n, changeLanguage } from '@/app/i18n.svelte';
import { recordToasts } from './toasts';

const toasts = recordToasts();
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  await documentStore
    .getState()
    .openBytes({ name: 'flat.pdf', bytes: await createBlankDocument() });
});
afterEach(() => {
  documentStore.getState().close();
  formStore.setState({ filling: false });
});
it('PDF Forms ribbon exposes fill navigation and completion on flat documents', async () => {
  renderSvelte(FormsTab, {});
  expect(screen.getByTestId('forms-next')).toBeDisabled();
  fireEvent.click(screen.getByTestId('forms-finish'));
  flushSync();
  await waitFor(() =>
    expect(toasts.some((x) => x.text === 'All required fields are complete.')).toBe(true),
  );
});
it('PDF Forms ribbon offers annotation-based check marks for flat documents', async () => {
  renderSvelte(FormsTab, {});
  expect(screen.getByTestId('forms-check')).toBeEnabled();
  fireEvent.click(screen.getByTestId('forms-check'));
  flushSync();
  await waitFor(() => expect(viewStore.getState().tool).toBe('stamp'));
  expect(annotationStore.getState().stamp).toMatchObject({
    kind: 'image',
    width: 24,
    labelKey: 'forms.fill.check',
  });
});
it('PDF Forms buttons keep the keyboard focus after their work', async () => {
  renderSvelte(FormsTab, {});
  const check = screen.getByTestId('forms-check');
  check.focus();
  fireEvent.click(check);
  flushSync();
  expect(check).toBeDisabled();
  // a browser blurs a button that gets disabled; jsdom does not
  check.blur();
  await waitFor(() => expect(document.activeElement).toBe(check));
});

afterEach(cleanupSvelte);
