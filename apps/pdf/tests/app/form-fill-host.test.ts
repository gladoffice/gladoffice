// SPDX-License-Identifier: Apache-2.0
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { flushSync } from 'svelte';
import '../engine/helpers/pdfium';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, beforeEach, expect, it } from 'vitest';
import FormsTab from '@/app/components/ribbon/tabs/FormsTab.svelte';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { useViewStore } from '@/app/stores/viewStore';
import { useFormStore } from '@/app/forms/formActions';
import { createBlankDocument } from '@/engine/pdfium/create';
import { initI18n, changeLanguage } from '@/app/i18n';
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  await useDocumentStore
    .getState()
    .openBytes({ name: 'flat.pdf', bytes: await createBlankDocument() });
});
afterEach(() => {
  useDocumentStore.getState().close();
  useUiStore.setState({ toasts: [] });
  useFormStore.setState({ filling: false });
});
it('PDF Forms ribbon exposes fill navigation and completion on flat documents', async () => {
  renderSvelte(FormsTab, {});
  expect(screen.getByTestId('forms-next')).toBeDisabled();
  fireEvent.click(screen.getByTestId('forms-finish'));
  flushSync();
  await waitFor(() =>
    expect(
      useUiStore.getState().toasts.some((x) => x.message === 'All required fields are complete.'),
    ).toBe(true),
  );
});
it('PDF Forms ribbon offers annotation-based check marks for flat documents', async () => {
  renderSvelte(FormsTab, {});
  expect(screen.getByTestId('forms-check')).toBeEnabled();
  fireEvent.click(screen.getByTestId('forms-check'));
  flushSync();
  await waitFor(() => expect(useViewStore.getState().tool).toBe('stamp'));
  expect(useAnnotationStore.getState().stamp).toMatchObject({
    kind: 'image',
    width: 24,
    labelKey: 'forms.fill.check',
  });
});

afterEach(cleanupSvelte);
